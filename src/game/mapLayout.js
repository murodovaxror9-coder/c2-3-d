// Sandvale — an original desert tactical map laid out on a 4m grid (40 × 40 cells = 160 m × 160 m).
// Legend:
//  #  tall building block        H  low wall (chest/head high cover)
//  .  sand ground                 ,  paved stone floor
//  c  single crate                k  stacked crates
//  C  crate under a roof          K  stacked crates under a roof
//  b  barrel cluster              t  roofed tunnel / hall (walkable)
//  d  doorway (walkable, lintel)  s  step (0.4m)   p  platform (0.8m)
//  A  bomb-site A marker          B  bomb-site B marker (paved)
//  N  Sentinels spawn (north)     S  Nomads spawn (south)
// Row 0 is the north edge (negative Z). Column 0 is the west edge (negative X).
// Areas: Site A, Sentinel spawn, Site B (north) · Long A, A short, Market, Mid + mid doors,
// Warehouse hall, B tunnel, B yard (middle) · Nomad courtyard (south).
export const CELL = 4;
export const LAYOUT = [
  '########################################',
  '#.k.......k..#.c........c.#...........k#',
  '#.sssssssc...#............#..,,,,,,,.c.#',
  '#.sppppps....d...NNNNNN...d..,,BBB,,...#',
  '#.sppApps....d...NNNNNN...d..,,BBB,,...#',
  '#.sppppps....#...NNNNNN...#..,,,,,,,...#',
  '#.sssssss..c.#.b........b.#..,,,,,,,...#',
  '#.........b..#............#.c..........#',
  '#............####......####...k........#',
  '#.....###dd######......#########....####',
  '#.....###..#####........########..c.####',
  '#.....###..#####.......k########....####',
  '#.c...###.........c.....########tttt####',
  '#.....###...............#tttttt#tttt####',
  '#.....##########........#tCtttt#tttt####',
  '#.....##########.....c..#tttttt#tttt####',
  '#.....##......b#........dtttKtt#tttt####',
  '#...k.##...c...#........#tttttt#tttt####',
  '#.....##.......####dd####ttttCt#tttt####',
  '#.....##..,,,..#........#ttttttttttt####',
  '#.....dd..,,,...........#ttttKtttttt####',
  '#.....##..,,,...........#tCtttt#tttt####',
  '#.....##..,,,..#........#tttttt#tttt####',
  '#.....##.......#........###d####tttt####',
  '#...c.##.....c.#.c......#......#tttt####',
  '#.....##b......#........#......#....####',
  '#.....##########....HH..#.k....#....####',
  '#.....##########......c.#..c...#.c..####',
  '#..b..##########k.......#.....b#....####',
  '#.....##########........#......#..k.####',
  '#.....##########........#......#....####',
  '#.....##########........##....##....####',
  '#...........c......b...................#',
  '#........k....,,,,,,,,,,,,..c........k.#',
  '#.....HHH.....,,SSSSSSSS,,....HHH......#',
  '#..c..........,,SSSSSSSS,,.............#',
  '#..........HH.,,SSSSSSSS,,.HH.......c..#',
  '#........c....,,,,,,,,,,,,.....k.......#',
  '#b....................................b#',
  '########################################',
];

/** Patrol destinations for bots (cell coordinates). */
export const KEY_POINTS = [
  [5, 4], [10, 6], [19, 4], [32, 3], [36, 6], [3, 14], [3, 26], [10, 11], [11, 20], [19, 13],
  [19, 24], [27, 17], [33, 17], [28, 26], [34, 26], [6, 35], [19, 33], [33, 35], [21, 29],
];

/** Market stalls: [cellX, cellZ, side of the wall they lean on (-1 = west, +1 = east)]. */
export const STALLS = [
  [8, 17, -1], [8, 23, -1], [14, 17, 1], [14, 23, 1],
];
