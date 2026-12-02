export const TASK_MARK_BOX = 14;

export const TASK_MARK_LINE_WIDTH = 1.5;

export const TASK_MARK_ROLE = { LINE: "line", FILL: "fill", CUT: "cut" };

export const TASK_MARK_ELEMENT = { CIRCLE: "circle", PATH: "path", RECT: "rect" };

export const TASK_MARK_LAYER = { LIT: "lit", UNLIT: "unlit" };

export const TASK_PRIORITY_UNLIT_OPACITY = 0.25;

const RING = { role: TASK_MARK_ROLE.LINE, element: TASK_MARK_ELEMENT.CIRCLE, cx: 7, cy: 7, r: 5.5 };

const DISC = {
  role: TASK_MARK_ROLE.FILL,
  element: TASK_MARK_ELEMENT.CIRCLE,
  cx: 7,
  cy: 7,
  r: 6.25,
};

export const TASK_STATUS_MARK = {
  BACKLOG: [{ ...RING, dash: [2, 1.8] }],
  TODO: [RING],
  IN_PROGRESS: [
    RING,
    { role: TASK_MARK_ROLE.FILL, element: TASK_MARK_ELEMENT.PATH, d: "M7 3.5a3.5 3.5 0 0 1 0 7Z" },
  ],
  DONE: [
    DISC,
    { role: TASK_MARK_ROLE.CUT, element: TASK_MARK_ELEMENT.PATH, d: "M4.4 7.2l1.8 1.8 3.5-3.6" },
  ],
  CANCELED: [
    DISC,
    { role: TASK_MARK_ROLE.CUT, element: TASK_MARK_ELEMENT.PATH, d: "M5 5l4 4M9 5l-4 4" },
  ],
};

const MARK_EDGE = { start: 1.5, end: 12.5 };

const BAR_WIDTH = 2.6;

const BARS = [
  { x: MARK_EDGE.start, y: 8.5, height: 4 },
  { x: 7 - BAR_WIDTH / 2, y: 5, height: 7.5 },
  { x: MARK_EDGE.end - BAR_WIDTH, y: MARK_EDGE.start, height: 11 },
];

const bars = (lit) =>
  BARS.map(({ x, y, height }, index) => ({
    role: TASK_MARK_ROLE.FILL,
    element: TASK_MARK_ELEMENT.RECT,
    x,
    y,
    width: BAR_WIDTH,
    height,
    rx: 0.75,
    layer: index < lit ? TASK_MARK_LAYER.LIT : TASK_MARK_LAYER.UNLIT,
  }));

export const TASK_PRIORITY_MARK = {
  NONE: BARS.map(({ x }) => ({
    role: TASK_MARK_ROLE.FILL,
    element: TASK_MARK_ELEMENT.RECT,
    x,
    y: 6.25,
    width: BAR_WIDTH,
    height: 1.5,
    rx: 0.6,
  })),
  URGENT: [
    {
      role: TASK_MARK_ROLE.FILL,
      element: TASK_MARK_ELEMENT.RECT,
      x: MARK_EDGE.start,
      y: MARK_EDGE.start,
      width: MARK_EDGE.end - MARK_EDGE.start,
      height: MARK_EDGE.end - MARK_EDGE.start,
      rx: 2.5,
    },
    { role: TASK_MARK_ROLE.CUT, element: TASK_MARK_ELEMENT.PATH, d: "M7 4v3.6M7 9.6v.2" },
  ],
  HIGH: bars(3),
  MEDIUM: bars(2),
  LOW: bars(1),
};

export const UNASSIGNED_MARK_BOX = 16;

export const UNASSIGNED_MARK_LINE_WIDTH = 1.25;

export const UNASSIGNED_SEAT_OPACITY = 0.62;

export const UNASSIGNED_RING_PATH_LENGTH = 40;

export const UNASSIGNED_MARK = {
  RING: [
    {
      role: TASK_MARK_ROLE.LINE,
      element: TASK_MARK_ELEMENT.CIRCLE,
      cx: 8,
      cy: 8,
      r: 7.3,
      dash: [3.2, 1.8],
    },
  ],
  SEAT: [
    { role: TASK_MARK_ROLE.FILL, element: TASK_MARK_ELEMENT.CIRCLE, cx: 8, cy: 6.6, r: 2.1 },
    {
      role: TASK_MARK_ROLE.FILL,
      element: TASK_MARK_ELEMENT.PATH,
      d: "M4.158 11.795A5.2 5.2 0 0 1 11.842 11.795A5.4 5.4 0 0 1 4.158 11.795Z",
    },
  ],
};
