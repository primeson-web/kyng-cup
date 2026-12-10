// Renderer-independent fixed-step simulation
export const WIDTH=320, HEIGHT=480, DURATION=30;
export class Game {
 constructor(seed=12345){this.seed=seed>>>0;this.time=30;this.score=0;this.combo=0;this.bestCombo=0;this.shots=0;this.hits=0;this.ball=null;this.targets=[];this.boost=0;this.events=[];this.tick=0;this.acc=0;this.spawn();this.bonus();}
 random(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/4294967296;}
 get multiplier(){return Math.min(5,1+Math.floor(this.combo/3));}
 get king(){return this.time<=5;}
 spawn(){this.targets=this.targets.filter(t=>t.kind!=='normal');for(let i=0;i<3;i++){const x=55+i*105;this.targets.push({x,y:45+this.random()*125,r:[29,22,16][i],points:[50,100,150][i],kind:'normal'});}}
 bonus(){this.targets=this.targets.filter(t=>t.kind==='normal');const kinds=['gold','double','danger'];const kind=kinds[Math.floor(this.tick/480)%3];this.targets.push({x:65+this.random()*190,y:210,r:15,points:kind==='gold'?500:100,kind,ttl:3});}
 velocity(dx,dy){if(!Number.isFinite(dx)||!Number.isFinite(dy)||dy>=-10)return null;const len=Math.hypot(dx,dy),speed=Math.min(1050,Math.max(650,len*6));return {x:160,y:440,vx:dx/len*speed,vy:dy/len*speed,walls:0,age:0};}
 advance(b,h){b.age+=h;b.x+=b.vx*h;b.y+=b.vy*h;if(b.x<8){b.x=16-b.x;b.vx=Math.abs(b.vx);b.walls++;}if(b.x>312){b.x=624-b.x;b.vx=-Math.abs(b.vx);b.walls++;}if(b.y<8){b.y=16-b.y;b.vy=Math.abs(b.vy);b.walls++;}}
 preview(dx,dy){const b=this.velocity(dx,dy),points=[];if(!b)return points;for(let i=0;i<240;i++){this.advance(b,1/120);if(i%5===0)points.push({x:b.x,y:b.y});if(b.y>460||this.targets.some(t=>Math.hypot(t.x-b.x,t.y-b.y)<t.r+6))break;}return points;}
 shoot(dx,dy){if(this.ball||this.time<=0)return false;const b=this.velocity(dx,dy);if(!b)return false;this.ball=b;this.shots++;return true;}
 finish(hit){if(!hit){this.combo=0;this.events.push({kind:'miss'});}this.ball=null;this.spawn();}
 step(dt){if(!Number.isFinite(dt)||dt<=0||this.time<=0)return;this.acc+=Math.min(dt,30);while(this.acc+1e-10>=1/120&&this.tick<3600){this.acc-=1/120;this.tick++;this.time=(3600-this.tick)/120;this.boost=Math.max(0,this.boost-1/120);if(this.tick===3000)this.events.push({kind:'king'});for(const t of this.targets)if(t.ttl!==undefined)t.ttl-=1/120;this.targets=this.targets.filter(t=>t.ttl===undefined||t.ttl>0);if(this.tick%480===0)this.bonus();const b=this.ball;if(!b)continue;this.advance(b,1/120);const t=this.targets.find(t=>Math.hypot(t.x-b.x,t.y-b.y)<t.r+6);if(t){this.targets=this.targets.filter(v=>v!==t);if(t.kind==='danger'){this.score=Math.max(0,this.score-200);this.finish(false);this.events.push({kind:'danger'});}else{this.combo++;this.hits++;this.bestCombo=Math.max(this.bestCombo,this.combo);const points=(t.points+(b.walls?250:0))*this.multiplier*(this.king?2:1)*(this.boost>0?2:1);this.score+=points;if(t.kind==='double')this.boost=5;this.events.push({kind:'hit',points,x:t.x,y:t.y,walls:b.walls});this.finish(true);}}else if(b.y>460||b.age>2)this.finish(false);}if(this.time<=0)this.ball=null;}
 drainEvents(){return this.events.splice(0);}
}
