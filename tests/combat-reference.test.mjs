import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import test from 'node:test';

// The development console can be removed from a production-only checkout.
const consolePresent=existsSync(new URL('../dev/admin/',import.meta.url));
test('combat references reproduce with and without the console probes',{skip:!consolePresent},async t=>{
  const {loadEngines,characterize,scenarios,variants}=await import('./combat-reference.mjs');
  const engines=await loadEngines();
  const random=Math.random;
  for (const scenario of scenarios) {
    await t.test(scenario.name,()=>{
      for (const {team,reversed} of variants(scenario)) {
        const replay=()=>characterize(engines,scenario,team,reversed);
        const result=replay();
        // Check reproducibility without enshrining the current targeting or interception bugs.
        assert.deepEqual(replay(),result,`team=${team}, reversed=${reversed}`);
        assert.equal(Math.random,random);
        assert.ok(result.survivors<=result.deployed);
        if (scenario.singleSquad) assert.equal(result.deployed-result.survivors,2);
        else assert.ok(result.impacts>0,'No combat recorded');
      }
    });
  }
  await t.test('the same shot has the same result in Free and Shield Wall',()=>{
    const free=scenarios.find(scenario=>scenario.name==='arrows-with-free');
    const wall=scenarios.find(scenario=>scenario.name==='arrows-with-shield-wall');
    for (const {team,reversed} of variants(free)) {
      assert.deepEqual(characterize(engines,free,team,reversed),characterize(engines,wall,team,reversed));
    }
  });
});
