import assert from 'node:assert/strict';
import { SECOND, Simulation, createScenario, replay, toSeconds } from '../src/index.js';

const simulation = new Simulation(createScenario('round-trip'));

simulation.advanceTo(600n * SECOND);
const request = simulation.view().messages.find(message => message.kind === 'request');
assert.ok(request);
assert.equal(request.receivedAtUs, 600n * SECOND);
console.log(`Mars receives the request at ${toSeconds(request.receivedAtUs)} s.`);

simulation.advanceTo(720n * SECOND);
const response = simulation.view().messages.find(message => message.kind === 'response');
assert.ok(response);
assert.equal(response.sentAtUs, 720n * SECOND);
console.log(`Mars finishes the work and sends its reply at ${toSeconds(response.sentAtUs)} s.`);

const restored = Simulation.fromSnapshot(JSON.stringify(simulation.snapshot()));
restored.advanceTo(1_320n * SECOND - 1n);
const earthBefore = restored.view('earth').worlds.find(world => world.profile.id === 'earth');
assert.ok(earthBefore);
assert.equal(earthBefore.knowledge.some(report => report.from === 'mars'), false);
console.log('Just before arrival, Earth has no report from Mars.');

restored.advanceTo(1_320n * SECOND);
const marsReport = restored.view('earth').worlds
  .find(world => world.profile.id === 'earth')?.knowledge.find(report => report.from === 'mars');
assert.ok(marsReport);
assert.equal(marsReport.observedAtUs, 720n * SECOND);
assert.equal(marsReport.receivedAtUs, 1_320n * SECOND);
assert.equal(marsReport.ageUs, 600n * SECOND);
assert.equal(marsReport.facts.completedRequests, 1);
console.log(`Earth receives the reply at ${toSeconds(marsReport.receivedAtUs)} s. The report is ${toSeconds(marsReport.ageUs)} s old.`);

const reconstructed = replay(JSON.stringify(restored.exportReplay()));
assert.deepEqual(reconstructed.snapshot(), restored.snapshot());
console.log('Snapshot restore and replay agree.');
