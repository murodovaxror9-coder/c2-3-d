// Sandvale — an original desert tactical map laid out on a 4m grid.
// Legend:
//  #  tall building block        H  low wall (chest/head high cover)
//  .  sand ground                 ,  paved stone floor
//  c  single crate                k  stacked crates
//  b  barrel cluster              t  roofed tunnel (walkable)
//  d  doorway (walkable, lintel)  s  step (0.4m)   p  platform (0.8m)
//  A  bomb-site A marker (paved)  B  bomb-site B marker (paved)
//  N  Sentinels spawn (north)     S  Nomads spawn (south)
// Row 0 is the north edge (negative Z). Column 0 is the west edge (negative X).
export const CELL = 4;
export const LAYOUT = [
  '################################',
  '#.k......k.#..c..c..#k.......kk#',
  '#.sssss....#........#...,,,,,..#',
  '#.spAps.c..d...NN...d...,BBB,.c#',
  '#.spppsc...d..NNNN..d...,BBB,..#',
  '#.sssss..b.#...NN...#.c.,,,,,..#',
  '#.......k..#.b......#......c...#',
  '#....##dd#####....#######......#',
  '#....##ss####......######.....##',
  '#.c..##..####..c...######..b..##',
  '#....##..####......######.....##',
  '#....##..........k.######.....##',
  '#..k.##..........k.######ttt####',
  '#....########......######ttt####',
  '#....########......######ttt####',
  '#.c..#########dd#########ttt####',
  '#....########......######ttt####',
  '#....########..c...######ttt####',
  '#....########......tttttttttt###',
  '#..c.########......######ttt####',
  '#....########...c..######.....##',
  '#....########......######.c...##',
  '#.b..########......######.....##',
  '#....########......######.....##',
  '#...c.......k...........k..b..##',
  '#.c.....HH..,,,,,,,,,,..HH....##',
  '#.........,,SSSSSSSSSS,,......##',
  '#..k......,,SSSSSSSSSS,,....k.##',
  '#.........,,,,,,,,,,,,,,......##',
  '#....c..HHH...........HHH..c..##',
  '#.............b...............##',
  '################################',
];
