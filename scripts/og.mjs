#!/usr/bin/env node
// Generate a themed 1200x630 OG image per game.
//
// Reads a JSON array on stdin (built by scripts/build-site.py from each
// game's game.json) and writes each entry's `output` PNG. The layout
// mirrors the main website's OG cards (yungsamd17.github.io/src/pages/og):
// dark #0e0e10 background, breadcrumb top-left, hostname top-right, large
// artwork left, Inter title and light subtitle right. The artwork is
// the game's actual page icon: by default the favicon artwork itself
// (icon tile plus glyph, exactly as generated for favicon.svg), or a
// game's optional high-resolution assets/og-icon.svg override passed
// in as "ogIconSvg". Flat, borderless, no glow and no tag pills by
// default, like the website; a game entry may opt in with
// "glow": true and/or "showTags": true.
//
// Text is rendered as Inter glyph paths via fontkit and rasterized with
// sharp, exactly like the website, so the build never depends on system
// fonts.

import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSync } from 'fontkit';
import sharp from 'sharp';

const fontPath = import.meta.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');
const inter = openSync(fileURLToPath(fontPath));
if (!('getVariation' in inter)) throw new Error('Expected a single Inter variable font');

const titleFont = inter.getVariation({ wght: 700 });
const currentCrumbFont = inter.getVariation({ wght: 600 });
const parentCrumbFont = inter.getVariation({ wght: 500 });
const labelFont = inter.getVariation({ wght: 400 });
const subtitleFont = inter.getVariation({ wght: 300 });
const tagFont = inter.getVariation({ wght: 500 });

// Match the site's dark theme in global.css.
const colors = { background: '#0e0e10', primary: '#e8e8ec', label: '#a0a0a8', secondary: '#808088' };
const hostname = 'yungsamd17.github.io';

function textWidth(font, text, size) {
  return font.layout(text).advanceWidth * size / font.unitsPerEm;
}

// Render the bundled Inter glyphs as paths so the build never depends on system fonts.
function renderText(font, text, x, y, size, fill, align = 'left') {
  const run = font.layout(text);
  const scale = size / font.unitsPerEm;
  const left = align === 'right' ? x - run.advanceWidth * scale : x;
  let advance = 0;
  const glyphs = run.glyphs.map((glyph, i) => {
    const { xAdvance, xOffset, yOffset } = run.positions[i];
    const path = `<path d="${glyph.path.toSVG()}" transform="translate(${advance + xOffset} ${yOffset})"/>`;
    advance += xAdvance;
    return path;
  });
  return `<g fill="${fill}" transform="translate(${left} ${y}) scale(${scale} ${-scale})">${glyphs.join('')}</g>`;
}

function renderBreadcrumb() {
  const x = 52;
  const y = 68;
  const size = 27;
  const gap = 12;
  const separatorX = x + textWidth(parentCrumbFont, 'yungsamd17', size) + gap;
  const currentX = separatorX + textWidth(labelFont, '/', size) + gap;
  return `${renderText(parentCrumbFont, 'yungsamd17', x, y, size, colors.secondary)}
  <g opacity="0.55">${renderText(labelFont, '/', separatorX, y, size, colors.secondary)}</g>
  ${renderText(currentCrumbFont, 'games', currentX, y, size, colors.primary)}`;
}

function wrapText(text, size, width, maxLines) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(subtitleFont, next, size) > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/[\s.,;:]+$/, '')}…`;
    return kept;
  }
  return lines;
}

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

// The artwork tile: the game's actual page icon, borderless.
// Default is the favicon artwork itself, scaled crisply as vector:
// the icon tile (rx 22% of size, as in favicon.svg) with the glyph at
// favicon proportions. A game may override with a high-resolution
// assets/og-icon.svg (passed as "ogIconSvg", self-contained square
// SVG); it is clipped to the same rounded tile.
function renderArtwork(game, tile) {
  const bg = game.iconBg || '#1e0b1c';
  const rx = Math.round(tile.size * 0.22);
  const clip = `<clipPath id="tileClip"><rect x="${tile.x}" y="${tile.y}" width="${tile.size}" height="${tile.size}" rx="${rx}"/></clipPath>`;
  if (game.ogIconSvg) {
    const viewBox = /viewBox="([^"]+)"/.exec(game.ogIconSvg)?.[1] || '0 0 512 512';
    const inner = game.ogIconSvg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    return `<defs>${clip}</defs>
  <g clip-path="url(#tileClip)"><svg x="${tile.x}" y="${tile.y}" width="${tile.size}" height="${tile.size}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid slice">${inner}</svg></g>`;
  }
  const fills = { accent: game.accent, accent2: game.accent2, bg };
  const [vx, vy, vw, vh] = game.icon.viewBox.split(/\s+/).map(Number);
  const scale = Math.min(tile.size / vw, tile.size / vh);
  const x = tile.x + (tile.size - vw * scale) / 2 - vx * scale;
  const y = tile.y + (tile.size - vh * scale) / 2 - vy * scale;
  const shapes = game.icon.shapes.map((shape) => {
    const fill = fills[shape.fill] || shape.fill;
    return shape.kind === 'path'
      ? `<path d="${escapeAttr(shape.d)}" fill="${fill}"/>`
      : `<circle cx="${shape.cx}" cy="${shape.cy}" r="${shape.r}" fill="${fill}"/>`;
  });
  return `<rect x="${tile.x}" y="${tile.y}" width="${tile.size}" height="${tile.size}" rx="${rx}" fill="${bg}"/>
  <g transform="translate(${x} ${y}) scale(${scale})">${shapes.join('')}</g>`;
}

function renderTags(game, x, y) {
  const size = 24;
  const height = 44;
  const padX = 18;
  const gap = 12;
  let cursor = x;
  const pills = [];
  for (const tag of game.tags || []) {
    const width = Math.ceil(textWidth(tagFont, tag, size)) + padX * 2;
    if (cursor + width > 1148) break;
    pills.push(`<g>
    <rect x="${cursor}" y="${y}" width="${width}" height="${height}" rx="${height / 2}" fill="${game.accent}" fill-opacity="0.13" stroke="${game.accent}" stroke-opacity="0.35"/>
    ${renderText(tagFont, tag, cursor + padX, y + height / 2 + size * 0.36, size, colors.primary)}
  </g>`);
    cursor += width + gap;
  }
  return pills.join('\n  ');
}

function renderSvg(game) {
  const tile = { x: 54, y: 138, size: 386 };
  // Flat and borderless by default, like the website (flat background,
  // flat icon tile, no stroke, no radial tint); "glow": true opts into
  // the tint behind the artwork.
  const glow = game.glow === true;
  const titleSize = Math.min(132, Math.floor(648 / textWidth(titleFont, game.title, 1)));
  const subtitleSize = 40;
  const lines = wrapText(game.description, subtitleSize, 642, 3);
  const titleY = 322;
  const subtitleY = titleY + 62;
  const tagsY = subtitleY + lines.length * 48 + 18;
  return `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${game.accent}" stop-opacity="0.20"/>
      <stop offset="0.55" stop-color="${game.accent}" stop-opacity="0.07"/>
      <stop offset="1" stop-color="${game.accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="${colors.background}"/>
  ${glow ? '<ellipse cx="247" cy="331" rx="430" ry="360" fill="url(#glow)"/>' : ''}
  ${renderArtwork(game, tile)}
  ${renderBreadcrumb()}
  ${renderText(labelFont, hostname, 1148, 68, 27, colors.label, 'right')}
  ${renderText(titleFont, game.title, 500, titleY, titleSize, colors.primary)}
  ${lines.map((line, index) => renderText(subtitleFont, line, 506, subtitleY + index * 48, subtitleSize, colors.secondary)).join('\n  ')}
  ${game.showTags === true ? renderTags(game, 506, tagsY) : ''}
</svg>`;
}

const games = JSON.parse(readFileSync(0, 'utf8'));
for (const game of games) {
  const png = await sharp(Buffer.from(renderSvg(game))).png().toBuffer();
  await mkdir(dirname(game.output), { recursive: true });
  await writeFile(game.output, png);
  console.log(`   -> ${game.output} (${png.length} bytes)`);
}
