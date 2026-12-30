import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MIND_ICONS } from '../mindmap/BrandIcons';
import { isPlainLogo, LOGOS, logoUrl } from './logos';

describe('slide logos', () => {
  it('has a drawing for every brand and nothing left over', () => {
    const brands = LOGOS.filter(logo => !isPlainLogo(logo.id));
    for (const { id } of brands) expect(existsSync(`public${logoUrl(id)}`), id).toBe(true);
    expect(readdirSync('public/logos').sort()).toEqual(brands.map(logo => `${logo.id}.svg`).sort());
    expect(new Set(LOGOS.map(logo => logo.id)).size).toBe(LOGOS.length);
  });
  it('keeps the logos that saved presentations may already use', () => {
    const ids = LOGOS.map(logo => logo.id);
    expect(ids).toEqual(expect.arrayContaining(MIND_ICONS.map(icon => icon.id).filter(id => id !== 'none')));
  });
  it('has drawings that bring nothing from outside', () => {
    for (const file of readdirSync('public/logos')) expect(readFileSync(`public/logos/${file}`, 'utf8').replace(/http:\/\/www\.w3\.org/g, ''), file).not.toMatch(/https?:|<script|currentColor/);
  });
});
