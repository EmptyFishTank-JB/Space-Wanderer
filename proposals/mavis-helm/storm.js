// All event positions are in km in Mavis's rotating frame. A wavefront grows
// from the discharge while the listener continues flying through that frame.
import { v3 } from '../../src/flight/world3d.js';
import { airAt } from '../../src/flight/atmosphere.js';

function burst(audio, noise, frequency, duration, level, pan, attack) {
  if (!audio?.enabled || audio.muted || level < .001) return;
  const ctx = audio.ctx, now = ctx.currentTime;
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
  const amp = ctx.createGain(), stereo = ctx.createStereoPanner();
  source.buffer = audio.N[noise];
  source.loop = true;
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(frequency, now);
  filter.frequency.exponentialRampToValueAtTime(frequency * .48, now + duration);
  amp.gain.setValueAtTime(.0001, now);
  amp.gain.exponentialRampToValueAtTime(level, now + attack);
  amp.gain.exponentialRampToValueAtTime(.0001, now + duration);
  stereo.pan.value = Math.max(-1, Math.min(1, pan));
  source.connect(filter).connect(amp).connect(stereo).connect(audio.master);
  source.onended = () => { for (const node of [source,filter,amp,stereo]) node.disconnect(); };
  source.start(now, Math.random() * source.buffer.duration);
  source.stop(now + duration);
}

export class MavisStorm {
  waves = [];
  flash = null;
  charge = 0;
  gustAt = 0;
  tickAt = 0;

  step(scene, craft, t, dt, audio) {
    const body = scene.byId[craft.fr.id];
    if (craft.fr.kind !== 'spin' || body?.b?.authored !== 'mavis' || v3.len(craft.p)-body.R > 180) {
      this.waves.length = 0; this.flash = null; this.charge = 0;
      return;
    }
    const air = airAt(body,craft.p,scene.mt);
    const activity = air.storm * air.clouds;
    this.charge += dt * activity;
    if (this.charge > 2) {
      this.charge = -3 - Math.random()*5;
      const lateral = (Math.random()-.5)*2, range = 1.4+Math.random()*6;
      const direction = v3.norm(v3.add(craft.f,v3.add(v3.mul(craft.r,lateral),v3.mul(craft.u,Math.random()*.85))));
      this.flash = {position:v3.add(craft.p,v3.mul(direction,range)),time:t,
        speed:Math.sqrt(1.4*3615*air.temperatureK)/1000};
      this.waves.push(this.flash);
    }
    this.waves = this.waves.filter(event => {
      const delta = v3.sub(event.position,craft.p), distance = v3.len(delta), age = t-event.time;
      if (age > 32) return false;
      if (age*event.speed < distance) return true;
      const pan = v3.dot(v3.norm(delta),craft.r), level = .75/(1+distance*.23);
      burst(audio,'pink',1600/(1+distance*.4),.3,level,pan,.012);
      burst(audio,'brown',180,2.8+distance*.12,level*1.7,pan*.6,.19);
      return false;
    });
    if (this.flash && t-this.flash.time > .85) this.flash=null;
    if (t>=this.gustAt) {
      const wind = Math.hypot(...air.windENU);
      burst(audio,'pink',320+wind*3,1.45,Math.min(.38,wind*.003)*air.clouds,Math.sin(t*.8)*.4,.3);
      this.gustAt=t+.7;
    }
    if (t>=this.tickAt) {
      const ice = condensate(air);
      if (ice>.08) burst(audio,'white',1900+Math.random()*2200,.045+Math.random()*.06,.12*ice,Math.random()*2-1,.003);
      this.tickAt=t+.08+Math.random()*.5/(.1+ice);
    }
  }
}

export function condensate(air) {
  return air.clouds * Math.min(1,Math.max(0,(245-air.temperatureK)/50)) * Math.min(1,Math.hypot(...air.windENU)/65);
}
