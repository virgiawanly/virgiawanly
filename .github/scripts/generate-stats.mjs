import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const USERNAME = process.env.GITHUB_USERNAME || 'virgiawanly';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const OUT_DIR = process.env.OUTPUT_DIR || 'dist';
const USE_MOCK = process.argv.includes('--mock');

const THEMES = {
  dark: {
    bg: '#0D1117',
    cardBg: '#161312',
    border: '#2E2520',
    title: '#F3EDE8',
    text: '#D4CAC2',
    muted: '#9A8E85',
    grid: '#26201D',
    primary: '#DA7757',
    secondary: '#F0A868',
    soft: '#E89B7C',
    ringTrack: '#26201D',
    gold: '#F5B942',
    silver: '#D6D0CA',
    bronze: '#D97B4A',
  },
  light: {
    bg: '#FFFFFF',
    cardBg: '#FCF7F4',
    border: '#E8D8CE',
    title: '#1F1612',
    text: '#3D2E27',
    muted: '#7A685E',
    grid: '#EFE4DC',
    primary: '#C45F3F',
    secondary: '#DA7757',
    soft: '#E08A4E',
    ringTrack: '#EDE1D9',
    gold: '#C97A12',
    silver: '#786D66',
    bronze: '#A84E24',
  },
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtNum(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return new Intl.NumberFormat('en-US').format(n);
}

function fmtShortDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function fmtRangeDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

async function fetchStats() {
  if (USE_MOCK) {
    const today = new Date();
    const days = [];
    for (let i = 364; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setUTCDate(d.getUTCDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const wave = Math.sin(i / 4) * 4 + Math.cos(i / 7) * 3;
      const count = i < 12 ? Math.max(1, Math.round(4 + wave)) : Math.max(0, Math.round(2 + wave));
      days.push({ date: iso, contributionCount: count });
    }
    return {
      login: USERNAME,
      name: 'Virgiawan',
      totalStars: 48,
      totalCommits: 642,
      totalPRs: 74,
      totalIssues: 29,
      totalRepos: 32,
      followers: 24,
      contributedTo: 18,
      totalContributions: days.reduce((s, d) => s + d.contributionCount, 0),
      days,
      languages: [
        { name: 'TypeScript', size: 420000, color: '#3178C6' },
        { name: 'PHP', size: 230000, color: '#777BB4' },
        { name: 'Dart', size: 175000, color: '#00B4AB' },
        { name: 'Go', size: 120000, color: '#00ADD8' },
        { name: 'JavaScript', size: 95000, color: '#F1E05A' },
        { name: 'Vue', size: 70000, color: '#41B883' },
        { name: 'CSS', size: 45000, color: '#563D7C' },
        { name: 'HTML', size: 30000, color: '#E34C26' },
      ],
    };
  }

  if (!TOKEN) {
    throw new Error('GITHUB_TOKEN (or GH_TOKEN) is required unless --mock is used.');
  }

  const query = `
    query($login: String!) {
      user(login: $login) {
        login
        name
        followers { totalCount }
        pullRequests(states: [OPEN, MERGED, CLOSED]) { totalCount }
        issues(states: [OPEN, CLOSED]) { totalCount }
        repositoriesContributedTo(contributionTypes: [COMMIT, ISSUE, PULL_REQUEST, REPOSITORY]) {
          totalCount
        }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: { field: STARGAZERS, direction: DESC }) {
          totalCount
          nodes {
            stargazerCount
            languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node {
                  name
                  color
                }
              }
            }
          }
        }
        contributionsCollection {
          totalCommitContributions
          restrictedContributionsCount
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': `${USERNAME}-profile-stats`,
    },
    body: JSON.stringify({ query, variables: { login: USERNAME } }),
  });

  if (!res.ok) {
    throw new Error(`GitHub GraphQL error: ${res.status} ${await res.text()}`);
  }

  const json = await res.json();
  if (json.errors) {
    throw new Error(`GitHub GraphQL returned errors: ${JSON.stringify(json.errors)}`);
  }

  const user = json.data.user;
  if (!user) {
    throw new Error(`User "${USERNAME}" not found.`);
  }

  const repos = user.repositories.nodes || [];
  const totalStars = repos.reduce((sum, r) => sum + (r.stargazerCount || 0), 0);

  const langMap = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node?.name;
      if (!name) continue;
      const prev = langMap.get(name) || { name, size: 0, color: edge.node?.color || null };
      prev.size += edge.size || 0;
      if (!prev.color && edge.node?.color) prev.color = edge.node.color;
      langMap.set(name, prev);
    }
  }

  const languages = [...langMap.values()]
    .sort((a, b) => b.size - a.size)
    .slice(0, 8);

  const days = [];
  for (const week of user.contributionsCollection.contributionCalendar.weeks || []) {
    for (const day of week.contributionDays || []) {
      days.push({ date: day.date, contributionCount: day.contributionCount || 0 });
    }
  }

  return {
    login: user.login,
    name: user.name || user.login,
    totalStars,
    totalCommits:
      (user.contributionsCollection.totalCommitContributions || 0) +
      (user.contributionsCollection.restrictedContributionsCount || 0),
    totalPRs: user.pullRequests.totalCount || 0,
    totalIssues: user.issues.totalCount || 0,
    totalRepos: user.repositories.totalCount || 0,
    followers: user.followers.totalCount || 0,
    contributedTo: user.repositoriesContributedTo.totalCount || 0,
    totalContributions: user.contributionsCollection.contributionCalendar.totalContributions || 0,
    days,
    languages,
  };
}

function computeStreaks(days) {
  let longest = { count: 0, start: null, end: null };
  let running = { count: 0, start: null, end: null };

  for (const day of days) {
    if (day.contributionCount > 0) {
      if (running.count === 0) {
        running = { count: 1, start: day.date, end: day.date };
      } else {
        running.count += 1;
        running.end = day.date;
      }
      if (running.count >= longest.count) {
        longest = { ...running };
      }
    } else {
      running = { count: 0, start: null, end: null };
    }
  }

  // Current streak: allow today (last entry) to be 0 if yesterday had contributions
  let current = { count: 0, start: null, end: null };
  if (days.length > 0) {
    let idx = days.length - 1;
    if (days[idx].contributionCount === 0 && idx > 0 && days[idx - 1].contributionCount > 0) {
      idx -= 1;
    }
    while (idx >= 0 && days[idx].contributionCount > 0) {
      if (current.count === 0) {
        current = { count: 1, start: days[idx].date, end: days[idx].date };
      } else {
        current.count += 1;
        current.start = days[idx].date;
      }
      idx -= 1;
    }
  }

  const rangeStart = days[0]?.date || null;
  const rangeEnd = days[days.length - 1]?.date || null;

  return { current, longest, rangeStart, rangeEnd };
}

function computeGrade(stats) {
  const score =
    stats.totalCommits * 0.6 +
    stats.totalPRs * 3 +
    stats.totalIssues * 1.5 +
    stats.totalStars * 6 +
    stats.followers * 2 +
    stats.contributedTo * 3;
  if (score >= 1200) return { label: 'S', pct: 0.96 };
  if (score >= 700) return { label: 'A+', pct: 0.88 };
  if (score >= 400) return { label: 'A', pct: 0.78 };
  if (score >= 220) return { label: 'B+', pct: 0.66 };
  if (score >= 100) return { label: 'B', pct: 0.54 };
  return { label: 'C', pct: 0.36 };
}

function trophyRank(value, thresholds) {
  const labels = ['C', 'B', 'A', 'AA', 'AAA', 'S', 'SS', 'SSS'];
  let idx = 0;
  for (let i = 0; i < thresholds.length; i += 1) {
    if (value >= thresholds[i]) idx = i + 1;
  }
  const rank = labels[Math.min(idx, labels.length - 1)];
  const nextTarget = thresholds[idx] || thresholds[thresholds.length - 1];
  const progress = idx >= thresholds.length ? 1 : Math.min(1, value / Math.max(1, nextTarget));
  return { rank, progress, level: idx };
}

function baseDefs(t, idPrefix) {
  return `
    <defs>
      <linearGradient id="${idPrefix}-accent" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${t.primary}"/>
        <stop offset="100%" stop-color="${t.secondary}"/>
      </linearGradient>
      <linearGradient id="${idPrefix}-area" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="${t.primary}" stop-opacity="0.34"/>
        <stop offset="65%" stop-color="${t.secondary}" stop-opacity="0.10"/>
        <stop offset="100%" stop-color="${t.bg}" stop-opacity="0"/>
      </linearGradient>
      <radialGradient id="${idPrefix}-glow" cx="85%" cy="20%" r="70%">
        <stop offset="0%" stop-color="${t.primary}" stop-opacity="0.14"/>
        <stop offset="60%" stop-color="${t.secondary}" stop-opacity="0.05"/>
        <stop offset="100%" stop-color="${t.bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
  `;
}

function renderStatsCard(stats, t, mode) {
  const w = 495;
  const h = 195;
  const grade = computeGrade(stats);
  const r = 38;
  const circ = 2 * Math.PI * r;
  const dash = (circ * grade.pct).toFixed(2);
  const gap = (circ - Number(dash)).toFixed(2);

  const rows = [
    { label: 'Total Stars Earned', value: fmtNum(stats.totalStars) },
    { label: 'Total Commits (last year)', value: fmtNum(stats.totalCommits) },
    { label: 'Total PRs', value: fmtNum(stats.totalPRs) },
    { label: 'Total Issues', value: fmtNum(stats.totalIssues) },
    { label: 'Contributed to', value: fmtNum(stats.contributedTo) },
  ];

  const rowsSvg = rows
    .map(
      (row, i) => `
      <g transform="translate(24, ${64 + i * 24})">
        <circle cx="4" cy="-4" r="3" fill="${i % 2 === 0 ? t.primary : t.secondary}"/>
        <text x="16" y="0" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="13" font-weight="500" fill="${t.text}">${escapeXml(row.label)}</text>
        <text x="275" y="0" text-anchor="end" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="13" font-weight="700" fill="${t.title}">${escapeXml(row.value)}</text>
      </g>`
    )
    .join('');

  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeXml(stats.name)}'s GitHub Stats">
  ${baseDefs(t, `stats-${mode}`)}
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${t.bg}" stroke="${t.border}"/>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="url(#stats-${mode}-glow)"/>
  <text x="24" y="34" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="17" font-weight="700" fill="url(#stats-${mode}-accent)">${escapeXml(stats.name)}'s GitHub Stats</text>
  ${rowsSvg}
  <g transform="translate(402, 108)">
    <circle cx="0" cy="0" r="${r}" stroke="${t.ringTrack}" stroke-width="6" fill="none"/>
    <circle cx="0" cy="0" r="${r}" stroke="url(#stats-${mode}-accent)" stroke-width="6" fill="none" stroke-linecap="round" stroke-dasharray="${dash} ${gap}" transform="rotate(-90)"/>
    <text x="0" y="9" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="28" font-weight="800" fill="${t.title}">${escapeXml(grade.label)}</text>
  </g>
</svg>`;
}

function renderStreakCard(stats, t, mode) {
  const w = 495;
  const h = 195;
  const { current, longest, rangeStart, rangeEnd } = computeStreaks(stats.days);

  const totalRange = rangeStart && rangeEnd ? `${fmtShortDate(rangeStart)} - ${fmtRangeDate(rangeEnd)}` : 'Past year';
  const currentRange =
    current.start && current.end
      ? current.start === current.end
        ? fmtShortDate(current.start)
        : `${fmtShortDate(current.start)} - ${fmtShortDate(current.end)}`
      : 'No active streak';
  const longestRange =
    longest.start && longest.end
      ? longest.start === longest.end
        ? fmtShortDate(longest.start)
        : `${fmtShortDate(longest.start)} - ${fmtShortDate(longest.end)}`
      : 'None yet';

  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeXml(stats.name)}'s Contribution Streak">
  ${baseDefs(t, `streak-${mode}`)}
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${t.bg}" stroke="${t.border}"/>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="url(#streak-${mode}-glow)"/>
  <line x1="165" y1="28" x2="165" y2="167" stroke="${t.border}" stroke-width="1"/>
  <line x1="330" y1="28" x2="330" y2="167" stroke="${t.border}" stroke-width="1"/>

  <g transform="translate(82.5, 0)">
    <text x="0" y="88" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="30" font-weight="800" fill="${t.title}">${escapeXml(fmtNum(stats.totalContributions))}</text>
    <text x="0" y="114" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="13" font-weight="600" fill="${t.text}">Total Contributions</text>
    <text x="0" y="136" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="10.5" fill="${t.muted}">${escapeXml(totalRange)}</text>
  </g>

  <g transform="translate(247.5, 0)">
    <circle cx="0" cy="78" r="38" stroke="${t.ringTrack}" stroke-width="5" fill="none"/>
    <circle cx="0" cy="78" r="38" stroke="url(#streak-${mode}-accent)" stroke-width="5" fill="none" stroke-linecap="round"/>
    <text x="0" y="88" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="28" font-weight="800" fill="${t.title}">${escapeXml(fmtNum(current.count))}</text>
    <text x="0" y="136" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="13" font-weight="700" fill="${t.primary}">Current Streak</text>
    <text x="0" y="156" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="10.5" fill="${t.muted}">${escapeXml(currentRange)}</text>
  </g>

  <g transform="translate(412.5, 0)">
    <text x="0" y="88" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="30" font-weight="800" fill="${t.title}">${escapeXml(fmtNum(longest.count))}</text>
    <text x="0" y="114" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="13" font-weight="600" fill="${t.text}">Longest Streak</text>
    <text x="0" y="136" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="10.5" fill="${t.muted}">${escapeXml(longestRange)}</text>
  </g>
</svg>`;
}

function renderTopLangsCard(stats, t, mode) {
  const w = 495;
  const h = 185;
  const barX = 24;
  const barY = 54;
  const barW = w - 48;
  const barH = 12;

  const fallbackColors = [t.primary, t.secondary, t.soft, '#D98E5C', '#F5B942', '#C96A5B', '#A68A7B', '#8B7B72'];
  const totalSize = stats.languages.reduce((s, l) => s + l.size, 0) || 1;
  const langs = stats.languages.map((l, idx) => ({
    ...l,
    pct: (l.size / totalSize) * 100,
    color: l.color || fallbackColors[idx % fallbackColors.length],
  }));

  let cursorX = barX;
  const segments = langs
    .map((l) => {
      const segW = Math.max(0, (l.pct / 100) * barW);
      const rect = `<rect x="${cursorX.toFixed(2)}" y="${barY}" width="${segW.toFixed(2)}" height="${barH}" fill="${escapeXml(l.color)}"/>`;
      cursorX += segW;
      return rect;
    })
    .join('');

  const legend = langs
    .map((l, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 24 + col * 228;
      const y = 92 + row * 23;
      return `
      <g transform="translate(${x}, ${y})">
        <circle cx="5" cy="-4" r="5" fill="${escapeXml(l.color)}"/>
        <text x="16" y="0" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="12.5" font-weight="600" fill="${t.text}">${escapeXml(l.name)}</text>
        <text x="208" y="0" text-anchor="end" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="12" fill="${t.muted}">${l.pct.toFixed(1)}%</text>
      </g>`;
    })
    .join('');

  const emptyState =
    langs.length === 0
      ? `<text x="24" y="108" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="13" fill="${t.muted}">No public language data yet.</text>`
      : '';

  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Most Used Languages">
  ${baseDefs(t, `langs-${mode}`)}
  <clipPath id="langs-${mode}-bar">
    <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6"/>
  </clipPath>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${t.bg}" stroke="${t.border}"/>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="url(#langs-${mode}-glow)"/>
  <text x="24" y="34" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="17" font-weight="700" fill="url(#langs-${mode}-accent)">Most Used Languages</text>
  <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6" fill="${t.ringTrack}"/>
  <g clip-path="url(#langs-${mode}-bar)">${segments}</g>
  ${legend}${emptyState}
</svg>`;
}

function renderActivityGraph(stats, t, mode) {
  const w = 990;
  const h = 250;
  const padL = 54;
  const padR = 28;
  const padT = 62;
  const padB = 42;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const recent = stats.days.slice(-30);
  const maxVal = Math.max(4, ...recent.map((d) => d.contributionCount));
  const yStep = Math.ceil(maxVal / 4);
  const yMax = yStep * 4;

  const points = recent.map((d, i) => {
    const x = padL + (recent.length > 1 ? (i / (recent.length - 1)) * plotW : plotW / 2);
    const y = padT + plotH - (d.contributionCount / yMax) * plotH;
    return { x, y, ...d };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const gridLines = [];
  for (let i = 0; i <= 4; i += 1) {
    const val = i * yStep;
    const y = padT + plotH - (i / 4) * plotH;
    gridLines.push(`
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="${t.grid}" stroke-width="1"/>
      <text x="${padL - 12}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="11" fill="${t.muted}">${val}</text>
    `);
  }

  const xLabels = points
    .filter((_, i) => i % 5 === 0 || i === points.length - 1)
    .map(
      (p) =>
        `<text x="${p.x.toFixed(1)}" y="${h - 16}" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="10.5" fill="${t.muted}">${escapeXml(fmtShortDate(p.date))}</text>`
    )
    .join('');

  const dots = points
    .map(
      (p) =>
        `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.contributionCount > 0 ? 3.5 : 2}" fill="${p.contributionCount > 0 ? t.primary : t.grid}" stroke="${t.bg}" stroke-width="1.5"/>`
    )
    .join('');

  const totalRecent = recent.reduce((s, d) => s + d.contributionCount, 0);

  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Contribution Activity Graph">
  ${baseDefs(t, `graph-${mode}`)}
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${t.bg}" stroke="${t.border}"/>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="url(#graph-${mode}-glow)"/>
  <text x="24" y="34" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="17" font-weight="700" fill="url(#graph-${mode}-accent)">Contribution Activity (Last 30 Days)</text>
  <text x="${w - 28}" y="34" text-anchor="end" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="12.5" font-weight="600" fill="${t.muted}">${escapeXml(fmtNum(totalRecent))} contributions</text>
  ${gridLines.join('')}
  <path d="${areaPath}" fill="url(#graph-${mode}-area)"/>
  <path d="${linePath}" fill="none" stroke="url(#graph-${mode}-accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
  ${dots}
  ${xLabels}
</svg>`;
}

function renderTrophies(stats, t, mode) {
  const w = 990;
  const h = 152;
  const items = [
    { label: 'Stars', value: stats.totalStars, ...trophyRank(stats.totalStars, [1, 10, 30, 75, 150, 300, 700, 1500]) },
    { label: 'Commits', value: stats.totalCommits, ...trophyRank(stats.totalCommits, [10, 50, 150, 350, 700, 1200, 2000, 3500]) },
    { label: 'Pull Requests', value: stats.totalPRs, ...trophyRank(stats.totalPRs, [1, 5, 15, 35, 75, 150, 300, 600]) },
    { label: 'Issues', value: stats.totalIssues, ...trophyRank(stats.totalIssues, [1, 5, 15, 30, 60, 120, 250, 500]) },
    { label: 'Repositories', value: stats.totalRepos, ...trophyRank(stats.totalRepos, [1, 5, 12, 24, 40, 65, 100, 150]) },
    { label: 'Followers', value: stats.followers, ...trophyRank(stats.followers, [1, 5, 15, 35, 75, 150, 300, 600]) },
  ];

  const cardGap = 14;
  const padX = 20;
  const cardW = (w - padX * 2 - cardGap * (items.length - 1)) / items.length;
  const cardY = 50;
  const cardH = 86;

  const trophyPath = 'M8 2h8v2h3v3c0 2.2-1.6 4-3.7 4.3A5.5 5.5 0 0 1 13 13.8V16h3v2H8v-2h3v-2.2a5.5 5.5 0 0 1-2.3-2.5C6.6 11 5 9.2 5 7V4h3V2zm-1 4v1c0 1.1.7 2.1 1.7 2.4-.2-.8-.3-1.6-.3-2.4V6H7zm10 0h-1.4v1c0 .8-.1 1.6-.3 2.4 1-.3 1.7-1.3 1.7-2.4V6z';

  const cards = items
    .map((item, i) => {
      const x = padX + i * (cardW + cardGap);
      const cupColor = item.level >= 5 ? t.primary : item.level >= 3 ? t.secondary : t.soft;
      const barW = cardW - 24;
      const fillW = Math.max(6, barW * item.progress);
      return `
      <g transform="translate(${x.toFixed(1)}, ${cardY})">
        <rect x="0" y="0" width="${cardW.toFixed(1)}" height="${cardH}" rx="10" fill="${t.cardBg}" stroke="${t.border}"/>
        <g transform="translate(12, 10) scale(0.95)">
          <path d="${trophyPath}" fill="${cupColor}"/>
        </g>
        <text x="${(cardW - 12).toFixed(1)}" y="24" text-anchor="end" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="11.5" font-weight="800" fill="${cupColor}">${escapeXml(item.rank)}</text>
        <text x="12" y="47" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="12" font-weight="700" fill="${t.title}">${escapeXml(item.label)}</text>
        <text x="12" y="63" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="11" fill="${t.muted}">${escapeXml(fmtNum(item.value))} total</text>
        <rect x="12" y="72" width="${barW.toFixed(1)}" height="4.5" rx="2.25" fill="${t.ringTrack}"/>
        <rect x="12" y="72" width="${fillW.toFixed(1)}" height="4.5" rx="2.25" fill="url(#trophies-${mode}-accent)"/>
      </g>`;
    })
    .join('');

  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GitHub Trophies">
  ${baseDefs(t, `trophies-${mode}`)}
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${t.bg}" stroke="${t.border}"/>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="url(#trophies-${mode}-glow)"/>
  <text x="24" y="32" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="17" font-weight="700" fill="url(#trophies-${mode}-accent)">GitHub Trophies</text>
  ${cards}
</svg>`;
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const stats = await fetchStats();

  const files = [];
  for (const mode of ['dark', 'light']) {
    const t = THEMES[mode];
    files.push([`stats-${mode}.svg`, renderStatsCard(stats, t, mode)]);
    files.push([`streak-${mode}.svg`, renderStreakCard(stats, t, mode)]);
    files.push([`top-langs-${mode}.svg`, renderTopLangsCard(stats, t, mode)]);
    files.push([`activity-graph-${mode}.svg`, renderActivityGraph(stats, t, mode)]);
    files.push([`trophies-${mode}.svg`, renderTrophies(stats, t, mode)]);
  }

  for (const [name, content] of files) {
    await writeFile(join(OUT_DIR, name), content, 'utf8');
  }

  console.log(`Generated ${files.length} SVG files in ${OUT_DIR}/ for ${stats.login}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
