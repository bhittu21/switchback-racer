// Where the specialist modules (loft, decals, bump, envmap, ray, param, flow, attrs, feel) connect to the game.
// Each list holds functions; modules push into them when they load (see mods.js). Order = import order in mods.js.
export const ON = {
  geo: [],     // (id, L, sp) once per car type after its model loads. L[0]/L[1] = near/far detail: { paint, trim, glass, lampR, lampF, wheel, cal } geometries. May change or add to them.
  car: [],     // (model, { id, lod, own, physical, paint, tier }) after a CarModel is built
  shade: [],   // (sh, key, mat) inside onBeforeCompile of every car material (key: 'paintfalse', 'painttrue', 'trim', 'glass')
  race: [],    // (race) after a Race is built
  step: [],    // (race, dt, input) after the driving step, before anything is drawn
  carFrame: [],// (race, e, dt, far) for each visible car, after its model is placed
  frame: [],   // (race, dt) after all cars, before the camera
  cam: [],     // (race, camera, dt) after the camera is placed
  end: []      // (race) when a race is removed: free what you made
};
export const run = (list, ...a) => { for (const f of list) f(...a); };
