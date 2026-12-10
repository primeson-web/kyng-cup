import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../public/challenge/engine.mjs';
function target(g,x=160,y=100,kind='normal',points=100){g.targets=[{x,y,r:25,kind,points}];}
test('exact 30 second duration and no shots after finish',()=>{const g=new Game();g.step(30);assert.equal(g.time,0);assert.equal(g.shoot(0,-100),false)});
test('direct shot',()=>{const g=new Game();target(g);assert.ok(g.shoot(0,-100));g.step(.7);assert.equal(g.score,100);assert.equal(g.hits,1)});
test('glass bank bonus',()=>{const g=new Game();target(g,160,136);g.shoot(100,-100);g.step(1);assert.equal(g.score,350)});
test('combo threshold and cap',()=>{const g=new Game();g.combo=2;assert.equal(g.multiplier,1);g.combo=3;assert.equal(g.multiplier,2);g.combo=99;assert.equal(g.multiplier,5)});
test('miss resets combo',()=>{const g=new Game();g.combo=6;g.targets=[];g.shoot(0,-100);g.step(2);assert.equal(g.combo,0)});
test('danger penalty',()=>{const g=new Game();g.score=300;g.combo=4;target(g,160,100,'danger');g.shoot(0,-100);g.step(.7);assert.equal(g.score,100);assert.equal(g.combo,0)});
test('gold target',()=>{const g=new Game();target(g,160,100,'gold',500);g.shoot(0,-100);g.step(.7);assert.equal(g.score,500)});
test('double target and subsequent double score',()=>{const g=new Game();target(g,160,100,'double');g.shoot(0,-100);g.step(.7);assert.ok(g.boost>0);target(g);g.shoot(0,-100);g.step(.7);assert.equal(g.score,300)});
test('king doubles score',()=>{const g=new Game();g.step(25);assert.ok(g.drainEvents().some(e=>e.kind==='king'));target(g);g.shoot(0,-100);g.step(.7);assert.equal(g.score,200)});
test('bonus appears without shots',()=>{const g=new Game();g.step(4);assert.ok(g.targets.some(t=>t.kind==='double'))});
test('preview pure',()=>{const g=new Game();const s=JSON.stringify(g);assert.ok(g.preview(100,-100).length);assert.equal(JSON.stringify(g),s)});
test('invalid input and simultaneous shots rejected',()=>{const g=new Game();assert.equal(g.shoot(NaN,-100),false);assert.equal(g.shoot(0,0),false);assert.ok(g.shoot(0,-100));assert.equal(g.shoot(0,-100),false)});
test('frame rate independence',()=>{const a=new Game(),b=new Game();a.shoot(40,-100);b.shoot(40,-100);a.step(1);for(let i=0;i<60;i++)b.step(1/60);assert.equal(a.score,b.score);assert.equal(a.time,b.time);assert.deepEqual(a.ball,b.ball)});
