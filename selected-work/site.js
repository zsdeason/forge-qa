'use strict';
const clip = document.querySelector('#clip');
const audio = document.querySelector('#mix');
const formats = [...document.querySelectorAll('[data-cut]')];
const waveform = document.querySelectorAll('.wave rect');
audio.addEventListener('play', () => clip.pause());
clip.addEventListener('play', () => audio.pause());
audio.addEventListener('timeupdate', () => {
  const pos = audio.duration ? audio.currentTime / audio.duration : 0;
  waveform.forEach((r,i) => r.setAttribute('opacity', i < pos*waveform.length ? '1' : '.68'));
});
for (const link of formats) {
  link.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.button) return;
    e.preventDefault();
    if (link.hasAttribute('aria-current')) return;
    const resume = !clip.paused;
    const pos = clip.ended ? 0 : clip.currentTime;
    clip.pause();
    formats.forEach(a => a.removeAttribute('aria-current'));
    link.setAttribute('aria-current','true');
    const tall = link.dataset.cut === 'vertical';
    clip.classList.toggle('tall',tall);
    clip.poster = 'media/'+link.dataset.cut+'.jpg';
    clip.src = link.href;
    clip.preload = 'metadata';
    clip.load();
    if (pos>0) clip.currentTime = pos;
    if (resume) clip.play().catch(()=>{ /* The viewer can resume via the native controls. */ });
  });
}
// The offline preview runner injects PLAN. A standard browser needs no runner.
if (window.PLAN?.preview) {
  window.setup = async () => {};
  window.draw = n => {
    const ids = ['top','relay','harbor','code','contact'];
    if (!n) window.scrollTo(0,0);
    else document.getElementById(ids[n]).scrollIntoView();
  };
}
