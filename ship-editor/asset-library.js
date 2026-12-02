// Catalog IDs are stable so a review link keeps opening the same proposal.
// For ordinary JSON proposals, the ID is also the folder under proposals/.
export const assetGroups = [
  { label: 'Ships', type: 'ship', entries: [
    { id: 'latchwing', name: 'Latchwing', prepare: async (project) => {
      const { bindLatchwingDrives } = await import('./drives.js');
      bindLatchwingDrives(project);
    } },
    { id: 'glassjack', name: 'Glassjack' },
    { id: 'sounder', name: 'Sounder' },
    { id: 'surveyor-refit', name: 'Surveyor · Refit', cutaway: true,
      load: async () => (await import('../proposals/surveyor/project.js')).loadSurveyor() },
    { id: 'spar', name: 'Spar · layout study', cutaway: true, load: () => study('sparStudy') },
  ] },
  { label: 'Ground vehicles', type: 'vehicle', entries: [
    { id: 'trailglass', name: 'Trailglass SRV · survey', load: () => study('trailglass', 'survey') },
    { id: 'trailglass-worklight', name: 'Trailglass SRV · work light', load: () => study('trailglass', 'worklight') },
    { id: 'srv-bay', name: 'Trailglass Beetle · bay assembly', cutaway: true, load: () => study('roverBay') },
    { id: 'srv-bay-cargo', name: 'Trailglass Beetle · cargo kit', cutaway: true, load: () => study('roverBay', 'cargo') },
    { id: 'srv-bay-passenger', name: 'Trailglass Beetle · passenger kit', cutaway: true, load: () => study('roverBay', 'passenger') },
    { id: 'srv-bay-lab', name: 'Trailglass Beetle · xeno-biology lab', cutaway: true, openCanopy: true,
      load: () => study('roverBay', 'lab') },
  ] },
  { label: 'Buildings and settlements', type: 'building', entries: [
    { id: 'surface-outpost', name: 'Surface Outpost · exterior', load: () => study('surfaceOutpost') },
  ] },
  { label: 'Stations', type: 'station', entries: [
    { id: 'station-concourse', name: 'Lantern Crown Station · concourse', cutaway: true, prepare: async (project) => {
      const { makeConcourse } = await import('../proposals/station-concourse/demo.js');
      return makeConcourse(project);
    } },
    { id: 'lantern-crown-exterior', name: 'Lantern Crown Station · exterior study', load: () => study('lanternCrown') },
  ] },
  { label: 'Props and equipment', type: 'prop', entries: [
    { id: 'power-cabinet', name: 'Power Distribution Cabinet', load: () => study('powerCabinet') },
  ] },
];

async function study(name, ...args) {
  const sources = await import('./asset-sources.js');
  return sources[name](...args);
}

export const assets = new Map(assetGroups.flatMap(({ type, entries }) =>
  entries.map((entry) => [entry.id, { ...entry, type }])));
