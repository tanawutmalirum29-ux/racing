import test from 'node:test';
import assert from 'node:assert/strict';
import {ManualInput,MANUAL_KEYS} from '../game/manual-input.mjs';
import {Track,Vehicle,DT} from '../game/physics.mjs';
test('independent touch and keyboard sources allow steering and drift together',()=>{
 const m=new ManualInput();m.down('p1','left');m.down('p2','drift');let c=m.command({speed:40});assert.ok(c.steer<0&&c.yawRate<0&&c.drift);m.down('k1','right');assert.equal(m.command({speed:40}).steer,0);m.up('p1');assert.ok(m.command({speed:40}).steer>0);m.up('p2');assert.equal(m.command({speed:40}).drift,false);m.clear();assert.equal(m.command({speed:40}).steer,0);
});
test('manual burst taps survive short presses, repeats require new edges and clear removes pending inputs',()=>{
 const m=new ManualInput();m.down('p1','mini');assert.equal(m.down('p1','mini'),false);m.up('p1');m.down('p2','mini');m.up('p2');m.down('p3','nitro');m.up('p3');
 let c=m.command({speed:40});assert.equal(c.mini,true);assert.equal(c.boost,true);c=m.command({speed:40});assert.equal(c.mini,false);assert.equal(c.boost,false);assert.equal(m.command({speed:40}).mini,true);assert.equal(m.command({speed:40}).mini,false);
 m.down('p','nitro');m.clear();assert.equal(m.command({speed:40}).boost,false);assert.equal(m.getState().nitro,false);
});
test('manual brake reduces throttle and speed-sensitive steering has correct direction',()=>{
 const m=new ManualInput();m.down('k','right');assert.ok(m.command({speed:60}).steer<m.command({speed:5}).steer);m.down('b','brake');const c=m.command({speed:30});assert.equal(c.throttle,0);assert.ok(c.brake>.8);m.up('b');assert.equal(m.command({speed:30}).throttle,1);assert.equal(MANUAL_KEYS.KeyC,'nitro');
});
test('manual commands actually move and brake the physics vehicle; empty boost cannot fire',()=>{
 const t=new Track(),v=new Vehicle(t),m=new ManualInput();for(let i=0;i<120;i++)v.step(m.command(v),DT);const speed=v.speed,heading=v.yaw;assert.ok(speed>8);
 m.down('p','right');for(let i=0;i<24;i++)v.step(m.command(v),DT);assert.ok(Math.atan2(Math.sin(v.yaw-heading),Math.cos(v.yaw-heading))>.03);m.up('p');
 m.down('b','brake');m.down('w','mini');m.down('c','nitro');for(let i=0;i<120;i++)v.step(m.command(v),DT);assert.ok(v.speed<speed);assert.equal(v.nitroCount,0);assert.equal(v.miniCount,0);
});

test('quick steering, drift and brake taps between ticks are real one-step commands',()=>{
 const m=new ManualInput();for(const [source,action] of [['p1','left'],['p2','drift'],['p3','brake']]){m.down(source,action);m.up(source);}
 assert.equal(m.getState().left,false);const c=m.command({speed:40});assert.ok(c.steer<0&&c.drift&&c.brake>.8);const n=m.command({speed:40});assert.equal(n.steer,0);assert.equal(n.drift,false);assert.equal(n.brake,0);
 m.down('cancel','right');m.up('cancel',true);assert.equal(m.command({speed:40}).steer,0);
 m.down('clear','left');m.up('clear');m.clear();assert.equal(m.command({speed:40}).steer,0);
});
