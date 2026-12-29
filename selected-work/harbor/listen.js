'use strict';
const el = name => document.getElementById(name);
const story = el('storyAudio');
const choices = document.querySelector('.answers');
const buttons = [...choices.querySelectorAll('button')];
const point = 16.61;
let pending = true;
const stamp=t=>'0:'+String(Math.floor(t)).padStart(2,'0');
function paintControls(){
  const total=Number.isFinite(story.duration)?story.duration:31;
  el('seek').max=total;
  el('seek').value=story.currentTime;
  el('seek').setAttribute('aria-valuetext',stamp(story.currentTime)+' of '+stamp(total));
  el('time').textContent=stamp(story.currentTime)+' / '+stamp(total);
  el('symbol').setAttribute('d',story.paused?'M6 3L21 12L6 21Z':'M5 4H10V20H5ZM14 4H19V20H14Z');
  el('play').setAttribute('aria-label',story.paused?'Play story':'Pause story');
}
function nativeControls(){
  el('transport').hidden=true;
  story.hidden=false;
  story.controls=true;
}
story.controls=false;
story.hidden=true;
el('transport').hidden=false;
el('play').onclick=()=>{
  if(!story.paused){story.pause();return;}
  if(story.ended)story.currentTime=0;
  story.play().catch(nativeControls);
};
el('seek').oninput=e=>{story.currentTime=Number(e.target.value);paintControls()};
story.addEventListener('error',nativeControls);
for(const name of ['loadedmetadata','timeupdate','pause','play','seeked','ended'])story.addEventListener(name,paintControls);
paintControls();
choices.hidden = false;
el('pause').hidden = false;
function resetGuess() {
  pending = true;
  el('feedback').hidden = true;
  el('clue').textContent = 'While you listen';
  buttons.forEach(b=>b.removeAttribute('aria-pressed'));
}
el('pause').onclick = () => {
  const active = el('pause').getAttribute('aria-pressed') !== 'true';
  el('pause').setAttribute('aria-pressed',String(active));
  el('pause').querySelector('span').textContent = active?'on':'off';
  if (!active && !pending) el('clue').textContent='Press play to continue';
};
story.addEventListener('timeupdate',()=>{
  if (story.currentTime < 0.12 && !pending && !story.ended) resetGuess();
  if (pending && !story.paused && story.currentTime >= point && story.currentTime < point+1) {
    pending = false;
    if(el('pause').getAttribute('aria-pressed')==='true') {
      story.pause();
      el('clue').textContent = 'Your turn · Pick a guess, then press play';
    }
  }
});
story.addEventListener('play',()=>{
  if (story.currentTime < .15) resetGuess();
  if (story.currentTime >= point) {
    pending = false;
    el('clue').textContent='Listen for the answer';
  }
});
story.addEventListener('ended',()=>{
  el('clue').textContent='Case solved · Listen again anytime';
  reveal();
});
function reveal(){
  const chosen=buttons.find(b=>b.getAttribute('aria-pressed')==='true');
  el('feedback').hidden=false;
  el('feedback').textContent=(chosen===buttons[1]?'You heard it! ':'')+'The crab found Ada’s bicycle bell. Can you copy its two little rings?';
}
buttons.forEach(button=>button.onclick=()=>{
  buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
  if (story.ended || story.currentTime>25) return reveal();
  el('feedback').hidden=false;
  el('feedback').textContent='Your guess is in. '+(story.paused?'Press play to find out.':'Listen for the answer.');
});
el('words').addEventListener('toggle',()=>{if (el('words').open) story.pause()});
document.querySelector('a[href="#words"]').addEventListener('click',()=>el('words').open=true);
async function setup(){
  if (window.PLAN?.preview && story.readyState<1) {
    await new Promise(resolve=>{
      story.addEventListener('loadedmetadata',resolve,{once:true});
      story.load();
      setTimeout(resolve,1500);
    });
  }
  if (window.PLAN?.showGuess) {
    story.muted=true;
    story.currentTime=16.28;
    await story.play();
    await new Promise(resolve=>setTimeout(resolve,1250));
    if (!story.paused || story.currentTime<16.6) throw Error('Missed the first guess');
  }
}
function draw(time){
  if (!window.PLAN?.preview) return;
  if(time===1) document.querySelector('#game').scrollIntoView();
  if(time===2){el('words').open=true;el('words').scrollIntoView()}
  if(time===3){el('words').open=false;window.scrollTo(0,0)}
}
