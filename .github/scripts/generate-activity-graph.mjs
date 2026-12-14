import { mkdir, writeFile } from "node:fs/promises";

const query = `
  query($login: String!) {
    user(login: $login) {
      contributionsCollection {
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

const response = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: {
    authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
    "content-type": "application/json",
  },
  body: JSON.stringify({
    query,
    variables: { login: process.env.GITHUB_USER },
  }),
});

if (!response.ok) {
  throw new Error(`GitHub GraphQL request failed: ${response.status} ${response.statusText}`);
}

const result = await response.json();
if (result.errors?.length) {
  throw new Error(`GitHub GraphQL error: ${result.errors.map(({ message }) => message).join("; ")}`);
}

const calendar = result.data?.user?.contributionsCollection?.contributionCalendar;
if (!calendar) {
  throw new Error(`No contribution calendar found for ${process.env.GITHUB_USER}`);
}

const today = new Date();
const endDate = today.toISOString().slice(0, 10);
const start = new Date(today);
start.setUTCDate(start.getUTCDate() - 364);
const startDate = start.toISOString().slice(0, 10);
const days = calendar.weeks
  .flatMap(({ contributionDays }) => contributionDays)
  .filter(({ date }) => date >= startDate && date <= endDate);

if (days.length === 0) {
  throw new Error("GitHub returned an empty contribution calendar");
}

const width = 960;
const height = 240;
const left = 58;
const right = 24;
const top = 26;
const bottom = 194;
const plotWidth = width - left - right;
const plotHeight = bottom - top;
const maxCount = Math.max(1, ...days.map(({ contributionCount }) => contributionCount));
const points = days.map(({ contributionCount }, index) => ({
  x: left + (index / Math.max(1, days.length - 1)) * plotWidth,
  y: bottom - (contributionCount / maxCount) * plotHeight,
}));
const linePath = points.map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
const areaPath = `${linePath} L${points.at(-1).x.toFixed(2)},${bottom} L${points[0].x.toFixed(2)},${bottom} Z`;
const ticks = [...new Set([0, Math.ceil(maxCount / 2), maxCount])];
const grid = ticks.map((count) => {
  const y = bottom - (count / maxCount) * plotHeight;
  return `<line x1="${left}" y1="${y.toFixed(2)}" x2="${width - right}" y2="${y.toFixed(2)}" stroke="#30363d"/><text x="${left - 10}" y="${(y + 4).toFixed(2)}" text-anchor="end" fill="#8b949e" font-size="11">${count}</text>`;
}).join("\n");
const months = days.flatMap(({ date }, index) => {
  if (date.slice(-2) !== "01") return [];
  const x = left + (index / Math.max(1, days.length - 1)) * plotWidth;
  const label = new Date(`${date}T00:00:00Z`).toLocaleString("en", { month: "short", timeZone: "UTC" });
  return [`<text x="${x.toFixed(2)}" y="${height - 15}" fill="#8b949e" font-size="11">${label}</text>`];
}).join("\n");

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title description">
  <title id="title">${calendar.totalContributions} GitHub contributions in the last year</title>
  <desc id="description">Daily GitHub contribution activity from ${startDate} through ${endDate}</desc>
  <defs>
    <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
      <stop offset="0%" stop-color="#9D4EDD" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#9D4EDD" stop-opacity="0.02"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="#0D1117"/>
  <g font-family="sans-serif">${grid}</g>
  <path d="${areaPath}" fill="url(#area)"/>
  <path d="${linePath}" fill="none" stroke="#9D4EDD" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
  <g font-family="sans-serif">${months}</g>
</svg>
`;

await mkdir("dist", { recursive: true });
await writeFile("dist/activity-graph.svg", svg);
