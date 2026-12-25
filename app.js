import { createReader, possible, SCREEN_W, PAD, PIC_W, PIC_H } from './reader.js';

// Security: refuse to run inside another website's page, where taps could be tricked
if (window.top !== window) { document.body.replaceChildren(); throw new Error('Framing is not allowed'); }

const $ = id => document.getElementById(id);
const QUESTIONS = [
  { key: 'feeling', ask: 'How do you feel today?', low: 'Very bad', high: 'Very good',
    words: ['Rough day', 'Not great', 'Okay', 'Good', 'Brilliant!'] },
  { key: 'calm', ask: 'How calm are you today?', low: 'Very stressed', high: 'Very calm',
    words: ['Very stressed', 'A bit tense', 'Okay', 'Calm', 'So relaxed!'] },
  { key: 'sleep', ask: 'How did you sleep last night?', low: 'Very badly', high: 'Very well',
    words: ['Hardly slept', 'Not great', 'Okay', 'Slept well', 'Like a log!'] },
];

// ---------- Saved readings (kept only on this phone) ----------
const between = (v, low, high) => Number.isFinite(v) && v >= low && v <= high;
const valid = r => r && between(r.time, 0, 8e15) && between(r.pulse, 1, 999) && between(r.sys, 1, 999) && between(r.dia, 1, 999)
  && QUESTIONS.every(q => between(r[q.key], 1, 10));

// Only accepts real readings, so damaged or tampered data can't break the app
function load() {
  const saved = localStorage.getItem('bp-checker-readings');
  if (!saved) return [];
  try {
    return JSON.parse(saved).filter(valid);
  } catch {
    localStorage.setItem('bp-checker-damaged', saved);                            // keep a copy rather than lose it
    localStorage.removeItem('bp-checker-readings');
    return [];
  }
}
const save = list => localStorage.setItem('bp-checker-readings', JSON.stringify(list));
const day = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const time = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function weekAverage() {
  const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - 6);
  const week = load().filter(r => r.time >= from.getTime());
  if (!week.length) return '';
  if (week.length === 1) return 'This is your only reading in the last 7 days.';
  const mean = key => Math.round(week.reduce((sum, r) => sum + r[key], 0) / week.length);
  return `Your average over the last 7 days is ${mean('sys')} / ${mean('dia')}, from ${week.length} readings.`;
}

// ---------- The sun and the week strip ----------
// mood goes from 0 (low) to 1 (great), and a touch past either end while it bounces
function sun(mood) {
  const m = Math.min(1, Math.max(0, mood)), size = 0.8 + mood * 0.26, reach = 74 + mood * 24, bend = (mood - 0.4) * 38;
  const rays = Array.from({ length: 12 }, (_, i) => {
    const a = i * Math.PI / 6 + mood * 1.6, x = Math.cos(a), y = Math.sin(a);       // the rays turn as it cheers up
    return `M${100 + x * 70} ${100 + y * 70}L${100 + x * reach} ${100 + y * reach}`;
  }).join('');
  const eyes = m > 0.85 ? 'M72 94Q79 84 86 94M114 94Q121 84 128 94' : 'M80 88v7M120 88v7';
  const brows = m < 0.3 ? 'M70 80L84 75M130 80L116 75' : '';
  const cloud = Math.max(0, 1 - m / 0.4);
  return `<svg class="sun" viewBox="0 0 200 200"><g transform="translate(100 100) scale(${size}) translate(-100 -100)">
    <path class="rays" d="${rays}" opacity="${0.45 + m * 0.55}"/><circle class="disc" cx="100" cy="100" r="56" fill="hsl(${36 + m * 3}, ${70 + m * 30}%, ${72 - m * 13}%)"/>
    <circle class="cheek" cx="66" cy="110" r="${5 + m * 5}"/><circle class="cheek" cx="134" cy="110" r="${5 + m * 5}"/>
    <path class="ink" d="${eyes}${brows}M${80 - m * 4} ${118 - bend / 4}Q100 ${118 + bend} ${120 + m * 4} ${118 - bend / 4}"/></g>
    ${cloud ? `<g opacity="${Math.min(1, cloud * 1.6)}" transform="translate(${(1 - cloud) * 60} 0)">
      <path class="rain" d="M132 168l-4 12M152 168l-4 12M172 168l-4 12"/>
      <path class="cloud" d="M126 160a17 17 0 0 1 0-34a24 24 0 0 1 45-6a20 20 0 0 1 6 40z"/></g>` : ''}</svg>`;
}

const still = matchMedia('(prefers-reduced-motion: reduce)');
let mood = 0.5, target = 0.5, speed = 0, bouncing = false;

// Springs the sun on the question screen towards its new mood, with a little wobble
function cheerTo(value) {
  target = value;
  if (still.matches) { mood = target; return drawMood(); }
  if (bouncing) return;
  bouncing = true;
  let last = performance.now();
  requestAnimationFrame(function bounce(now) {
    for (let left = Math.min(50, now - last); left > 0; left -= 8) {
      const t = Math.min(8, left) / 1000;
      speed += ((target - mood) * 260 - speed * 15) * t;
      mood += speed * t;
    }
    last = now;
    bouncing = Math.abs(target - mood) > 0.002 || Math.abs(speed) > 0.01;
    if (!bouncing) { mood = target; speed = 0; }
    drawMood();
    if (bouncing) requestAnimationFrame(bounce);
  });
}

function drawMood() {
  $('face').innerHTML = sun(mood);
  $('question').style.setProperty('--gloom', Math.max(0, 1 - mood / 0.4));          // the sky dims when things are low
}

// Little hearts and stars fly out of the sun
function burst(id) {
  if (still.matches) return;
  for (let i = 0; i < 16; i++) {
    const bit = document.createElement('span'), a = i * Math.PI / 8, far = 80 + (i % 3) * 22;
    bit.className = 'bit';
    bit.textContent = '\u2665\u2605'[i % 2] + '\uFE0E';                         // plain shapes, not emoji
    bit.style.color = ['#c73e2b', '#ff8a3c', '#e8559a', '#f0a010'][i % 4];
    $(id).append(bit);
    bit.animate([{ transform: 'translate(-50%, -50%) scale(0.3)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * far}px), calc(-50% + ${Math.sin(a) * far}px)) rotate(${i * 40}deg) scale(1.2)`, opacity: 1, offset: 0.6 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * far * 1.15}px), calc(-50% + ${Math.sin(a) * far * 1.15 + 30}px)) rotate(${i * 60}deg) scale(0.8)`, opacity: 0 }],
    { duration: 1100, easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' }).onfinish = () => bit.remove();
  }
}

function showWeek(id) {
  const saved = new Set(load().map(r => new Date(r.time).toDateString()));
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
  $(id).replaceChildren(...days.map((d, i) => {
    const li = document.createElement('li'), dot = document.createElement('i'), on = saved.has(d.toDateString());
    li.className = `${on ? 'on' : ''} ${i === 6 ? 'now' : ''}`;
    li.setAttribute('aria-label', `${d.toLocaleDateString('en-GB', { weekday: 'long' })}, ${on ? 'done' : 'no reading'}`);
    dot.textContent = on ? '\u2713' : '';
    li.append(dot, i === 6 ? 'Today' : d.toLocaleDateString('en-GB', { weekday: 'short' }));
    return li;
  }));
  return days.filter(d => saved.has(d.toDateString())).length;
}

// ---------- Moving between screens ----------
let draft = {}, step = 0, answered = false, shown = null;

function show(id) {
  if (id !== 'camera') stopCamera();
  if (id === 'home') { lastShot = null; showHome(); }                          // forget the picture once it's finished with
  if (id === 'list') showList();
  for (const s of document.querySelectorAll('section')) s.hidden = s.id !== id;
  scrollTo(0, 0);
  document.querySelector(`#${id} h1`).focus({ preventScroll: true });
}

function showHome() {
  const last = load().at(-1);
  const today = last && new Date(last.time).toDateString() === new Date().toDateString();
  const hour = new Date().getHours();
  $('today').textContent = today ? 'All done for today!' : hour < 12 ? 'Good morning!' : hour < 18 ? 'Good afternoon!' : 'Good evening!';
  $('latest').textContent = last
    ? `${today ? `Today at ${time(last.time)}` : `Ready for today's check? Last time, ${day(last.time)}`}: ${last.sys} / ${last.dia}, pulse ${last.pulse}`
    : 'Take your blood pressure, then take a picture of the monitor while the numbers are showing.';
  $('homeSun').innerHTML = sun(1);
  $('scene').style.setProperty('--rise', 19 + 2.6 * showWeek('homeWeek'));       // higher with every day done
}

// ---------- Camera ----------
let stream = null, timer = 0, session = 0, reader = null, recent = [], lastShot = null;

async function startCamera() {
  draft = {}; reader = createReader(); recent = []; lastShot = null;
  $('light').hidden = true;
  $('hint').textContent = 'Starting the camera';
  $('frame').className = '';
  show('camera');
  const mine = ++session;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: false,
      video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (mine !== session) return s.getTracks().forEach(t => t.stop());        // they left while it was starting
    stream = s;
    $('video').srcObject = s;
    await $('video').play();
    $('hint').textContent = "Fit the monitor's screen in the box";
    timer = setTimeout(scan, 300);
  } catch {
    if (mine === session) showType("The camera isn't available. You can type the numbers in, or allow the camera in your iPhone's Settings.");
  }
}

function stopCamera() {
  session++;
  clearTimeout(timer);
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  $('video').srcObject = null;
}

// Copies the part of the camera picture behind the box, plus a margin around it
function takeShot() {
  const video = $('video'), v = video.getBoundingClientRect(), box = $('frame').getBoundingClientRect();
  const k = Math.max(v.width / video.videoWidth, v.height / video.videoHeight), unit = box.width / SCREEN_W;
  const left = v.left + (v.width - video.videoWidth * k) / 2, top = v.top + (v.height - video.videoHeight * k) / 2;
  const canvas = document.createElement('canvas');
  canvas.width = PIC_W; canvas.height = PIC_H;
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(video,
    (box.left - PAD * unit - left) / k, (box.top - PAD * unit - top) / k, PIC_W * unit / k, PIC_H * unit / k, 0, 0, PIC_W, PIC_H);
  return canvas;
}

function scan() {
  if ($('video').videoWidth) {
    const shot = takeShot(), px = shot.getContext('2d').getImageData(0, 0, PIC_W, PIC_H).data, gray = new Float32Array(PIC_W * PIC_H);
    for (let i = 0; i < gray.length; i++) gray[i] = 0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2];
    const r = reader.add(gray);                                                // combines this picture with the last few seconds
    lastShot = shot;
    if (!r.problem) return showCheck(r, shot);
    recent = [...recent, r].slice(-8);
    const often = test => recent.filter(test).length >= 5;
    const dark = gray.reduce((sum, v) => sum + v, 0) / gray.length < 45;
    if (dark && stream?.getVideoTracks()[0]?.getCapabilities?.().torch) $('light').hidden = false;
    $('frame').className = often(p => p.near) ? 'near' : '';
    const hint = often(p => p.problem === 'glare') ? 'Slowly tilt the phone to move the shine'
      : often(p => p.near) ? 'Nearly there, keep it in the box'
      : dark ? "It's a bit dark here. Try more light" : "Fit the monitor's screen in the box";
    if ($('hint').textContent !== hint) $('hint').textContent = hint;
  }
  timer = setTimeout(scan, 90);
}

function showCheck(r, shot) {
  draft = { sys: r.sys, dia: r.dia, pulse: r.pulse };
  $('cSys').textContent = r.sys; $('cDia').textContent = r.dia; $('cPulse').textContent = r.pulse;
  const c = $('shot');
  c.width = PIC_W - PAD * 2; c.height = PIC_H - PAD * 2;
  c.getContext('2d').drawImage(shot, -PAD, -PAD);
  show('check');
}

function showType(message = '') {
  $('tSys').value = draft.sys ?? ''; $('tDia').value = draft.dia ?? ''; $('tPulse').value = draft.pulse ?? '';
  $('wrong').textContent = message;
  $('sendShot').hidden = !lastShot;
  show('type');
}

// ---------- The three questions ----------
function showQuestion(n) {
  step = n;
  const q = QUESTIONS[n], value = draft[q.key];
  answered = value !== undefined;
  shown = null;
  $('step').setAttribute('aria-label', `Question ${n + 1} of ${QUESTIONS.length}`);
  $('step').replaceChildren(...QUESTIONS.map((_, i) => { const bar = document.createElement('i'); bar.className = i <= n ? 'on' : ''; return bar; }));
  $('ask').textContent = q.ask; $('low').textContent = q.low; $('high').textContent = q.high;
  $('slider').value = value ?? 5;
  $('next').textContent = n === QUESTIONS.length - 1 ? 'Save' : 'Next';
  showScore();
  show('question');
}

function showScore() {
  const value = Number($('slider').value), now = answered ? value : 0;
  if (now === shown) return;                                                  // still on the same dot
  const slid = shown !== null;
  shown = now;
  $('word').textContent = answered ? QUESTIONS[step].words[Math.ceil(value / 2) - 1] : '';
  $('score').textContent = answered ? value : 'Slide the dot';
  $('score').className = answered ? '' : 'empty';
  cheerTo(answered ? (value - 1) / 9 : 0.5);
  if (slid && value === 10) burst('mood');
  $('next').disabled = !answered;
  $('dots').replaceChildren(...Array.from({ length: 10 }, (_, i) => {
    const dot = document.createElement('i');
    dot.className = !answered || i >= value ? '' : i === value - 1 ? 'on pop' : 'on';
    return dot;
  }));
}

function finish() {
  try {
    save([...load(), { time: Date.now(), ...draft }]);
  } catch {
    return alert("This couldn't be saved. Your phone may be out of space. Please write the numbers down.");
  }
  navigator.storage?.persist?.();
  $('dReading').textContent = `${draft.sys} / ${draft.dia}`;
  $('dPulse').textContent = `Pulse ${draft.pulse}`;
  $('dAverage').textContent = weekAverage();
  $('cheer').innerHTML = sun(1);
  showWeek('doneWeek');
  show('done');
  burst('cheer');
}

// ---------- My readings ----------
const answers = r => `Feeling ${r.feeling}, calm ${r.calm}, sleep ${r.sleep} (out of 10)`;

function showList() {
  const list = load().reverse();
  $('average').textContent = list.length ? weekAverage() : 'Nothing saved yet.';
  $('send').hidden = !list.length;
  $('rows').replaceChildren(...list.map(r => {
    const li = document.createElement('li'), b = document.createElement('b'), remove = document.createElement('button'), p = document.createElement('p'), when = document.createElement('span');
    li.className = 'card';
    when.textContent = `${day(r.time)}, ${time(r.time)}`;
    b.textContent = `${r.sys} / ${r.dia}`;
    remove.textContent = 'Remove'; remove.className = 'quiet';
    remove.setAttribute('aria-label', `Remove ${day(r.time)} ${time(r.time)}`);
    remove.onclick = () => {
      if (!confirm(`Remove ${r.sys} / ${r.dia} from ${day(r.time)}? This can't be undone.`)) return;
      save(load().filter(x => x.time !== r.time));
      showList();
    };
    p.append(...[`Pulse ${r.pulse}`, `Feeling ${r.feeling}/10`, `Calm ${r.calm}/10`, `Sleep ${r.sleep}/10`].map(text => {
      const tag = document.createElement('em');
      tag.textContent = text;
      return tag;
    }));
    li.append(when, b, remove, p);
    return li;
  }));
}

async function share(data) {
  try { await navigator.share(data); } catch (e) { if (e.name !== 'AbortError') alert("Sharing isn't available here."); }
}

// ---------- Backup ----------
// The backup is a small text file. Restoring adds any readings that are missing and never changes or removes one.
async function saveBackup() {
  const list = load(), name = `BP backup ${new Date().toISOString().slice(0, 10)}.txt`;
  if (!list.length) return alert('There are no readings to back up yet.');
  const file = new File([JSON.stringify({ app: 'Blood Pressure Daily Checker', readings: list })], name, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [file] })) return share({ files: [file] });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file); link.download = name;
  link.click();
}

async function restoreBackup(file) {
  let found = [];
  try { found = JSON.parse(await file.text()).readings.filter(valid); } catch { /* not a backup: handled below */ }
  if (!found.length) return alert("That file isn't a backup from this app. Nothing was changed.");
  const list = load(), have = new Set(list.map(r => r.time));
  const extra = found.filter(r => !have.has(r.time) && have.add(r.time))
    .map(({ time, sys, dia, pulse, feeling, calm, sleep }) => ({ time, sys, dia, pulse, feeling, calm, sleep }));
  if (extra.length) save([...list, ...extra].sort((a, b) => a.time - b.time));
  showList();
  alert(extra.length ? `Added ${extra.length} reading${extra.length === 1 ? '' : 's'} from the backup.` : 'You already have every reading in that backup.');
}

// ---------- Buttons ----------
$('backup').onclick = saveBackup;
$('restore').onclick = () => $('backupFile').click();
$('backupFile').onchange = async () => {
  const [file] = $('backupFile').files;
  if (file) await restoreBackup(file);
  $('backupFile').value = '';
};
$('light').onclick = () => {
  stream?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
  $('light').hidden = true;
};
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => show(b.dataset.go);
$('start').onclick = startCamera;
$('typeInstead').onclick = () => { draft = {}; showType(); };
$('right').onclick = () => showQuestion(0);
$('fix').onclick = () => showType();
$('form').onsubmit = e => {
  e.preventDefault();
  const [sys, dia, pulse] = ['tSys', 'tDia', 'tPulse'].map(id => Number($(id).value));
  if (!sys || !dia || !pulse) return $('wrong').textContent = 'Please fill in all three numbers.';
  if (!possible(sys, dia, pulse)) return $('wrong').textContent = "Those numbers don't look right. Please check them against the monitor.";
  draft = { ...draft, sys, dia, pulse };
  document.activeElement.blur();
  showQuestion(0);
};
$('sendShot').onclick = () => lastShot.toBlob(blob => share({ files: [new File([blob], 'monitor.png', { type: 'image/png' })] }));
const answer = () => { answered = true; showScore(); };
$('slider').oninput = answer;
const pointTo = e => {                                                        // tapping or dragging anywhere on the line works
  const line = $('slider').getBoundingClientRect(), dot = 26;
  $('slider').value = Math.round(1 + 9 * (e.clientX - line.left - dot) / (line.width - dot * 2));
  answer();
};
$('track').onpointerdown = e => { $('track').setPointerCapture(e.pointerId); pointTo(e); };
$('track').onpointermove = e => { if (e.buttons) pointTo(e); };
$('next').onclick = () => {
  draft[QUESTIONS[step].key] = Number($('slider').value);
  step < QUESTIONS.length - 1 ? showQuestion(step + 1) : finish();
};
$('back').onclick = () => (step ? showQuestion(step - 1) : showType());
$('copy').onclick = async () => {
  const link = location.origin + location.pathname;
  try { await navigator.clipboard.writeText(link); $('copy').textContent = 'Copied. Now open Safari'; } catch { prompt('Copy this link, then paste it into Safari:', link); }
};
$('send').onclick = () => share({ text: 'Blood pressure readings\n\n' + load().reverse()
  .map(r => `${day(r.time)}, ${time(r.time)}: ${r.sys}/${r.dia}, pulse ${r.pulse}. ${answers(r)}`).join('\n') });

document.addEventListener('visibilitychange', () => {
  if (document.hidden && !$('camera').hidden) show('home');                    // never leave the camera running
  else if (!document.hidden && !$('home').hidden) showHome();                  // a new day may have started
});

navigator.serviceWorker?.register('sw.js');
const agent = navigator.userAgent, onIphone = /iPhone|iPad/.test(agent);
// The Home Screen icon opens "?app", so it always goes straight into the app
const installed = location.search === '?app' || navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const inSafari = /Version\/.*Safari/.test(agent) && !/CriOS|FxiOS|EdgiOS|GSA|FBAN|FBAV|Instagram|Line\//.test(agent);
$('inSafari').hidden = !inSafari;
$('notSafari').hidden = inSafari;
$('getIcon').hidden = !onIphone || installed;

// "Get the app" gives the iPhone an Apple profile that only adds the icon.
// GitHub labels the file as plain data, so it's handed over with Apple's own label to make the iPhone offer to install it.
const PROFILE = 'BP-Checker.mobileconfig';
let profile = null;
if (onIphone && !installed && inSafari) fetch(PROFILE).then(r => (r.ok ? r.arrayBuffer() : null)).then(data => { profile = data; }).catch(() => {});
$('get').onclick = () => {
  if (!profile) { location.href = PROFILE; return; }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([profile], { type: 'application/x-apple-aspen-config' }));
  link.download = PROFILE;
  document.body.append(link);
  link.click();
  link.remove();
};
show(onIphone && !installed ? 'install' : 'home');
