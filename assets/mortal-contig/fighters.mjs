const asset = path => new URL(path, import.meta.url).href;

const stanceFrames = [{column: 0, row: 0, duration: 1000}];
const idleFrames = [
  {column: 0, row: 0, duration: 300},
  {column: 1, row: 0, duration: 190},
  {column: 0, row: 1, duration: 310},
  {column: 1, row: 1, duration: 190},
];

function animations(id, stillWidth) {
  return {
    stance: {
      src: asset(`characters/${id}/stance.webp`),
      width: stillWidth, height: 1000, columns: 1, rows: 1,
      anchor: [.5, .997], frames: stanceFrames,
    },
    idle: {
      src: asset(`animations/${id}-idle.webp`),
      width: 530, height: 768, columns: 2, rows: 2,
      anchor: [.5, 762 / 768], frames: idleFrames, loop: true,
    },
  };
}

export const cast = [
  {
    name: 'CONTIG',
    portrait: asset('portraits/contig.webp'),
    sourceFacing: 'right',
    scale: 1,
    contact: [.15, .85],
    animations: animations('contig', 646),
  },
  {
    name: 'LOCUS',
    portrait: asset('portraits/locus.webp'),
    sourceFacing: 'left',
    scale: 175 / 190,
    contact: [.17, .83],
    animations: animations('locus', 605),
  },
];
