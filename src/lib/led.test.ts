import { describe, expect, it } from 'vitest';
import { adoptLamp, isPrivateIPv4, lampIdOf, parseLampInvite, adalight, buildLayout, crc32, DEFAULT_LED, fastLedSketch, lamp888Layout, lampCurrentScale, lampHost, lampTarget, lampUrl, ledStats, sampleLeds, sceneBinary, sceneFrameCap, toLed } from './led';

describe('LED layout', () => {
  it('fills a 12 in square at 30 LEDs/m', () => {
    const l = buildLayout(DEFAULT_LED);
    expect(l.cols).toBe(l.rows);
    expect(l.leds.length).toBe(l.cols * l.rows);
    expect(l.leds.map((x) => x.i)).toEqual(l.leds.map((_, i) => i));
  });

  it('snakes serpentine rows', () => {
    const l = buildLayout({ ...DEFAULT_LED, frameW: 100, frameH: 60, pitch: 20, margin: 10 });
    const row0 = l.leds.filter((x) => x.row === 0).map((x) => x.col);
    const row1 = l.leds.filter((x) => x.row === 1).map((x) => x.col);
    expect(row0).toEqual([0, 1, 2, 3, 4]);
    expect(row1).toEqual([4, 3, 2, 1, 0]);
  });

  it('starts from the bottom when asked', () => {
    const l = buildLayout({ ...DEFAULT_LED, start: 'bottom' });
    expect(l.leds[0].row).toBe(l.rows - 1);
  });

  it('circles and ovals use fewer LEDs, about pi/4 of the grid', () => {
    const rect = buildLayout(DEFAULT_LED).leds.length;
    const circle = buildLayout({ ...DEFAULT_LED, shape: 'circle' }).leds.length;
    expect(circle / rect).toBeGreaterThan(0.55);
    expect(circle / rect).toBeLessThan(0.85);
    const oval = buildLayout({ ...DEFAULT_LED, frameH: 500, shape: 'oval' }).leds.length;
    expect(oval).toBeGreaterThan(circle);
  });

  it('estimates power', () => {
    const l = buildLayout(DEFAULT_LED);
    const s = ledStats(l, DEFAULT_LED);
    expect(s.maxAmps).toBeCloseTo(l.leds.length * 0.06);
    expect(s.psu).toMatch(/^5 V \d+ A/);
  });
});

describe('LED output', () => {
  it('gamma keeps black and full white, dims the middle', () => {
    expect(toLed(0, 1, 2.2)).toBe(0);
    expect(toLed(255, 1, 2.2)).toBe(255);
    expect(toLed(128, 1, 2.2)).toBeLessThan(64);
  });

  it('samples in data-line order', () => {
    const l = buildLayout({ ...DEFAULT_LED, frameW: 40, frameH: 40, pitch: 20, margin: 10 }); // 2 cols x 2 rows
    const rgba = new Uint8ClampedArray([10, 0, 0, 255, 20, 0, 0, 255, 30, 0, 0, 255, 40, 0, 0, 255]);
    const { screen } = sampleLeds(l, rgba, 1, 1);
    expect(Array.from(screen).filter((_, i) => i % 3 === 0)).toEqual([10, 20, 40, 30]);
  });

  it('frames Adalight packets', () => {
    const p = adalight(new Uint8Array(300 * 3));
    expect(Array.from(p.slice(0, 6))).toEqual([0x41, 0x64, 0x61, 0x01, 0x2b, 0x01 ^ 0x2b ^ 0x55]);
    expect(p.length).toBe(906);
  });

  it('writes a FastLED sketch', () => {
    const src = fastLedSketch([new Uint8Array([1, 2, 3])], 1, 30, 'Test');
    expect(src).toContain('#define NUM_LEDS 1');
    expect(src).toContain('{1,2,3}');
  });
});

describe('LED direction', () => {
  it('bounce uses the same grid as forward', () => {
    expect(buildLayout({ ...DEFAULT_LED, mount: 'bounce' }).leds.length).toBe(buildLayout(DEFAULT_LED).leds.length);
  });

  it('edge lighting runs one strip around the inside edge', () => {
    const s = { ...DEFAULT_LED, mount: 'edge' as const };
    const l = buildLayout(s);
    const perimeter = 4 * (s.frameW - 2 * s.margin);
    expect(l.leds.length).toBe(Math.floor(perimeter / s.pitch - 0.5) + 1); // first LED half a step in
    expect(l.runs).toBe(1);
    expect(l.leds[0].x).toBeCloseTo(s.margin + s.pitch / 2);
    expect(l.leds[0].y).toBeCloseTo(s.margin);
    // steps between neighbours are one LED spacing (corners cut a little shorter)
    for (let i = 1; i < l.leds.length; i++) expect(Math.hypot(l.leds[i].x - l.leds[i - 1].x, l.leds[i].y - l.leds[i - 1].y)).toBeLessThanOrEqual(s.pitch + 0.01);
  });

  it('edge lighting follows a circle', () => {
    const s = { ...DEFAULT_LED, mount: 'edge' as const, shape: 'circle' as const };
    const l = buildLayout(s);
    const r = s.frameW / 2 - s.margin;
    expect(Math.abs(l.leds.length - (2 * Math.PI * r) / s.pitch)).toBeLessThan(2);
    for (const p of l.leds) expect(Math.hypot(p.x - s.frameW / 2, p.y - s.frameH / 2)).toBeCloseTo(r, 0);
  });
});

describe('WLED still', () => {
  it('lists every LED as hex in wiring order with brightness', async () => {
    const { wledStill } = await import('./led');
    const cmd = JSON.parse(wledStill(new Uint8Array([255, 0, 16, 1, 2, 3]), 2, 0.5, 'Alpenglow'));
    expect(cmd.seg[0].i).toEqual(['FF0010', '010203']);
    expect(cmd.seg[0].fx).toBe(0);
    expect(cmd.bri).toBe(128);
    expect(cmd.on).toBe(true);
  });
});

describe('888LIGHT + ATMS', () => {
  it('lays out the ring and Jewel in the measured order', () => {
    const l = lamp888Layout();
    expect(l.leds.length).toBe(23);
    // LED 0 at ~10 o'clock (upper left), LED 4 at ~7 o'clock: counter-clockwise.
    expect(l.leds[0].x).toBeLessThan(25);
    expect(l.leds[0].y).toBeLessThan(25);
    expect(l.leds[4].y).toBeGreaterThan(25);
    expect(l.leds[16]).toMatchObject({ x: 25, y: 25 });
    // LED 17 at ~12:30, just right of top.
    expect(l.leds[17].x).toBeGreaterThan(25);
    expect(l.leds[17].y).toBeLessThan(18);
    for (const p of l.leds) expect(Math.hypot(p.x - 25, p.y - 25)).toBeLessThan(19.5);
  });

  it('crc32 matches zlib', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('packs the header little-endian with the payload crc', () => {
    const f = [new Uint8Array([1, 2, 3, 4, 5, 6]), new Uint8Array([7, 8, 9, 10, 11, 12])];
    const b = sceneBinary(f, 2, 20, 1);
    expect(b.length).toBe(16 + 12);
    expect(String.fromCharCode(...b.subarray(0, 4))).toBe('ATMS');
    expect([b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11]]).toEqual([1, 3, 2, 0, 2, 0, 20, 255]);
    expect(new DataView(b.buffer).getUint32(12, true)).toBe(crc32(b.subarray(16)));
    expect(sceneBinary([f[0]], 2, 1, 0.5)[5]).toBe(2);
  });

  it('caps the 888LIGHT package at 64 KB', () => {
    const n = sceneFrameCap(23, 65536);
    expect(16 + n * 69).toBeLessThanOrEqual(65536);
    expect(16 + (n + 1) * 69).toBeGreaterThan(65536);
  });

  it('builds the lamp link', () => {
    const u = lampUrl('888light.local', new Uint8Array([0xfb, 0xff]), 'Lençóis & co');
    expect(u).toBe('http://888light.local/atmos#s=-_8&n=Len%C3%A7%C3%B3is%20%26%20co');
    expect(lampHost(' http://192.168.1.40/ ')).toBe('192.168.1.40');
    expect(lampHost('888LIGHT.local')).toBe('888light.local');
    expect(lampHost('bad host')).toBeNull();
  });
});

describe('888LIGHT current limit', () => {
  it('leaves dim skies alone and scales full white to 450 mA', () => {
    expect(lampCurrentScale(new Uint8Array(69).fill(80))).toBe(1); // ~433 mA
    // 23 LEDs × 3 channels × 20 mA = 1380 mA at full white.
    expect(lampCurrentScale(new Uint8Array(69).fill(255))).toBeCloseTo(450 / 1380, 6);
  });

  it('opens the IP only once it has worked', () => {
    const l = { id: 'a', name: 'Office', host: '888light-ab12.local', ip: '192.168.1.40' };
    expect(lampTarget(l)).toBe('888light-ab12.local');
    expect(lampTarget({ ...l, preferIp: true })).toBe('192.168.1.40');
    expect(lampTarget({ ...l, ip: '', preferIp: true })).toBe('888light-ab12.local');
  });
});

describe('888LIGHT lamps by chip ID', () => {
  it('reads the ID from the 5.3 address only', () => {
    expect(lampIdOf('888light-7c3a.local')).toBe('7C3A');
    expect(lampIdOf('888LIGHT-7C3A.local')).toBe('7C3A');
    expect(lampIdOf('888light.local')).toBeNull();
    expect(lampIdOf('192.168.1.107')).toBeNull();
  });

  it('accepts only home-network IPs', () => {
    for (const ip of ['10.0.0.5', '172.16.0.1', '172.31.255.254', '192.168.1.107']) expect(isPrivateIPv4(ip)).toBe(true);
    for (const ip of ['8.8.8.8', '172.32.0.1', '192.169.1.1', '192.168.1.256', '192.168.1', 'evil.com']) expect(isPrivateIPv4(ip)).toBe(false);
  });

  it('parses the lamp app link and ignores bad ones', () => {
    expect(parseLampInvite('?lamp=888light-7c3a.local&ip=192.168.1.107&name=888LIGHT%207C3A')).toEqual({ lampId: '7C3A', host: '888light-7c3a.local', ip: '192.168.1.107', name: '888LIGHT 7C3A' });
    expect(parseLampInvite('?lamp=888light-7c3a.local')).toMatchObject({ name: '888LIGHT 7C3A', ip: undefined });
    expect(parseLampInvite('?lamp=evil.com&ip=192.168.1.2')).toBeNull();
    expect(parseLampInvite('?lamp=888light-7c3a.local&ip=8.8.8.8')).toBeNull();
    expect(parseLampInvite('?lamp=888light-7c3a.local.evil.com')).toBeNull();
    expect(parseLampInvite('')).toBeNull();
  });

  it('updates the same lamp by ID or address, and adds new ones', () => {
    const lamps = [{ id: 'a', name: 'Office', host: '888light-7c3a.local', ip: '192.168.1.5', preferIp: true }];
    const moved = adoptLamp(lamps, { lampId: '7C3A', host: '888light-7c3a.local', ip: '192.168.1.107', name: 'x' }, () => 'n');
    expect(moved).toMatchObject({ id: 'a', added: false });
    expect(moved.lamps[0]).toMatchObject({ name: 'Office', lampId: '7C3A', ip: '192.168.1.107', preferIp: false });
    const legacy = adoptLamp([{ id: 'b', name: 'Lamp', host: '888light.local' }], { lampId: '7C3A', host: '888light-7c3a.local', name: '888LIGHT 7C3A' }, () => 'n');
    expect(legacy).toMatchObject({ id: 'n', added: true });
    expect(legacy.lamps).toHaveLength(2);
    // A different known lamp at that address is not this one.
    const other = adoptLamp([{ id: 'o', lampId: '7C3A', name: 'Office', host: '192.168.1.9' }], { lampId: '9F01', host: '192.168.1.9', name: '888LIGHT 9F01' }, () => 'n');
    expect(other).toMatchObject({ id: 'n', added: true });
    expect(adoptLamp([{ id: 'p', name: 'Typed', host: '192.168.1.9' }], { lampId: '9F01', host: '192.168.1.9', name: 'x' }, () => 'n', false)).toMatchObject({ id: 'n', added: true });
    const nullHost = adoptLamp(lamps, { lampId: '7C3A', host: null, ip: null, name: 'x' }, () => 'n');
    expect(nullHost.lamps[0]).toMatchObject({ host: '888light-7c3a.local', ip: '192.168.1.5' });
  });
});
