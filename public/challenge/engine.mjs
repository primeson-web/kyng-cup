// Renderer-independent arcade simulation. Coordinates in court units.
export const WIDTH=320, HEIGHT=480, DURATION=30;
export class Game {
 constructor(seed=12345){this.seed=seed>>>0;this.time=DURATION;this.score=0;this.combo=0;this.bestCombo=0;this.shots=0;this.hits=0;this.ball=null;this.targets=[];this.boost=0;this.events=[];this.spawn();}
 random(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/4294967296;}
 get multiplier(){return Math.min(5,1+Math.floor(Math.max(0,this.combo-1)/2));}
 get king(){return this.time<=5;}
 spawn(){this.targets=[0,1,2].map((i)=>({x:55+i*105,y:45+this.random()*145,r:[29,22,15][i],points:[50,100,150][i],kind:'normal'}));if(this.random()<.65){const kinds=['gold','double','danger'];this.targets.push({x:80+this.random()*160,y:210,r:13,points:500,kind:kinds[Math.floor(this.random()*3)],ttl:2.5});}}
 shoot(dx,dy){if(this.ball||this.time<=0||!Number.isFinite(dx)||!Number.isFinite(dy)||dy>=-10)return false;const len=Math.hypot(dx,dy);const speed=Math.min(850,Math.max(390,len*5));this.ball={x:160,y:440,vx:dx/len*speed,vy:dy/len*speed,walls:0,age:0};this.shots++;return true;}
 finish(hit){if(!hit){this.combo=0;this.events.push({kind:'miss'});}this.ball=null;this.spawn();}
 step(dt){if(!Number.isFinite(dt)||dt<=0)return;while(dt>0&&this.time>0){const h=Math.min(dt,1/120,this.time);dt-=h;this.time=Math.max(0,this.time-h);this.boost=Math.max(0,this.boost-h);for(const t of this.targets)if(t.ttl!==undefined)t.ttl-=h;this.targets=this.targets.filter(t=>t.ttl===undefined||t.ttl>0);const b=this.ball;if(!b)continue;b.age+=h;b.x+=b.vx*h;b.y+=b.vy*h;if(b.x<8||b.x>312){b.x=Math.max(8,Math.min(312,b.x));b.vx*=-1;b.walls++;}if(b.y<8){b.y=8;b.vy=Math.abs(b.vy);b.walls++;}const t=this.targets.find(t=>Math.hypot(t.x-b.x,t.y-b.y)<t.r+6);if(t){if(t.kind==='danger'){this.score=Math.max(0,this.score-200);this.finish(false);}else{this.combo++;this.hits++;this.bestCombo=Math.max(this.bestCombo,this.combo);const points=(t.points+(b.walls?250:0))*this.multiplier*(this.king?2:1)*(this.boost>0?2:1);this.score+=points;if(t.kind==='double')this.boost=5;this.events.push({kind:'hit',points,x:t.x,y:t.y,walls:b.walls});this.finish(true);}}else if(b.y>460||b.age>2.2)this.finish(false);}if(this.time<=0)this.ball=null;}
 drainEvents(){return this.events.splice(0);}
}
