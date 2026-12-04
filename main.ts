import './index.css';
import { AIRCRAFT_CATALOG, getAircraftSpec } from './aircraftData';
import { SoundEngine } from './soundEngine';
import { createDefaultProgress } from './storage';
import type { FlightEngine, FlightInputState } from './FlightEngine';
import type { AircraftId, HudSnapshot, WeatherMode } from './types';

function element<ElementType extends HTMLElement = HTMLElement>(id: string): ElementType {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing interface element: ${id}`);
  return node as ElementType;
}

const silhouettes: Record<AircraftId, string> = {
  f22: 'M60 3 66 15 68 23 94 36 101 43 76 41 78 47 86 53 70 51 67 55 61 53 59 53 53 55 50 51 34 53 42 47 44 41 19 43 26 36 52 23 54 15Z',
  f35: 'M60 3Q66 9 67 23L92 35 97 43 74 40 75 47 84 54 68 51 64 56H56L52 51 36 54 45 47 46 40 23 43 28 35 53 23Q54 9 60 3Z',
  su57: 'M60 3 66 14 69 22 92 35 100 39 99 45 77 43 77 48 89 54 77 53 68 51 66 56H61L60 51 59 56H54L52 51 43 53 31 54 43 48 43 43 21 45 20 39 28 35 51 22 54 14Z',
  rafale: 'M60 3 65 15 66 23 78 19 75 25 68 27 97 46 76 46 74 53 65 51 64 56 56 56 55 51 46 53 44 46 23 46 52 27 45 25 42 19 54 23 55 15Z',
  su30: 'M60 2 66 14 67 23 79 20 74 26 72 29 100 37 104 45 81 43 76 40 76 46 91 56 72 53 69 58 63 57 60 52 57 57 51 58 48 53 29 56 44 46 44 40 39 43 16 45 20 37 48 29 46 26 41 20 53 23 54 14Z',
  typhoon: 'M60 3 65 15 67 23 81 20 76 27 70 28 95 47 74 46 70 51 66 56 54 56 50 51 46 46 25 47 50 28 44 27 39 20 53 23 55 15Z',
  valkyrie: 'M60 2 67 17 73 23 99 31 107 45 80 43 74 51 81 56 65 53 60 58 55 53 39 56 46 51 40 43 13 45 21 31 47 23 53 17Z',
};

const defaults = createDefaultProgress();
const aircraftList = element('aircraft-list');
const weather = element<HTMLSelectElement>('weather');
const ratings = element('ratings');
const launchButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-launch]'));
const controls = element<HTMLDialogElement>('controls-dialog');
const flight = element('flight');
const canvasHost = element('flight-canvas');
const flightHud = element('flight-hud');
const message = element('flight-message');
const targets = element('flight-targets');
const stick = element('flight-stick');
const exitButton = element<HTMLButtonElement>('flight-exit');
const cameraButton = element<HTMLButtonElement>('flight-camera');
const soundButton = element<HTMLButtonElement>('flight-sound');
const pauseButton = element<HTMLButtonElement>('flight-pause');
const missileButton = element<HTMLButtonElement>('flight-missile');
const specialButton = element<HTMLButtonElement>('flight-special');
const pageSections = document.querySelectorAll<HTMLElement>('body > header, body > main, body > footer');

const fields = {
  speed: element('hud-speed'),
  heading: element('hud-heading'),
  altitude: element('hud-altitude'),
  weather: element('hud-weather'),
  weapons: element('hud-weapons'),
  health: element('hud-health'),
  score: element('hud-score'),
  warning: element('hud-warning'),
};

let selected = defaults.selectedJet;
let muted = defaults.muted;
let engine: FlightEngine | null = null;
let sound: SoundEngine | null = null;
let paused = false;
let session = 0;
let launchTrigger: HTMLButtonElement | null = null;
const markers = new Map<string, HTMLButtonElement>();

function setText(node: Element, value: string | number) {
  const text = String(value);
  if (node.textContent !== text) node.textContent = text;
}

function selectAircraft(id: AircraftId) {
  selected = id;
  const aircraft = getAircraftSpec(id);
  for (const card of aircraftList.querySelectorAll('button')) {
    card.setAttribute('aria-pressed', String(card.dataset.aircraft === id));
  }
  setText(element('aircraft-role'), aircraft.role);
  setText(element('aircraft-name'), aircraft.name);
  setText(element('aircraft-description'), aircraft.description);
  ratings.replaceChildren();

  for (const [label, value] of [['Speed', aircraft.speedRating], ['Handling', aircraft.handlingRating], ['Armor', aircraft.armorRating]] as const) {
    const row = document.createElement('div');
    const name = document.createElement('span');
    const meter = document.createElement('progress');
    const score = document.createElement('span');
    row.className = 'rating';
    name.textContent = label;
    meter.setAttribute('aria-label', label);
    meter.max = 100;
    meter.value = value;
    score.className = 'rating-value';
    score.textContent = String(value);
    row.append(name, meter, score);
    ratings.append(row);
  }
}

AIRCRAFT_CATALOG.forEach((aircraft, index) => {
  const card = document.createElement('button');
  card.className = 'aircraft-card';
  card.type = 'button';
  card.dataset.aircraft = aircraft.id;
  card.innerHTML = `<span class="aircraft-number" aria-hidden="true">${String(index + 1).padStart(2, '0')} / 07</span>
    <svg class="aircraft-diagram" viewBox="0 0 120 60" aria-hidden="true"><path d="M7 10V2h10m86 0h10v8M7 50v8h10m86 0h10v-8M10 30h100M60 0v60" fill="none" stroke="currentColor" stroke-opacity=".2" stroke-width=".6" stroke-dasharray="3 2"/><path d="${silhouettes[aircraft.id]}" fill="currentColor" fill-opacity=".13" stroke="currentColor" stroke-width=".95" stroke-linejoin="round"/><path d="m60 13-3 13 3 5 3-5Zm-10 20 5 16m15-16-5 16" fill="none" stroke="currentColor" stroke-opacity=".68" stroke-width=".7"/></svg>
    <strong></strong>`;
  setText(card.querySelector('strong')!, aircraft.name);
  card.addEventListener('click', () => selectAircraft(aircraft.id));
  aircraftList.append(card);
});

selectAircraft(selected);
document.querySelectorAll('[data-controls]').forEach((button) => {
  button.addEventListener('click', () => controls.showModal());
});

function showMessage(text: string) {
  message.hidden = !text;
  setText(message, text);
}

function updateHud(snapshot: HudSnapshot) {
  flightHud.hidden = false;
  if (snapshot.isPaused && !paused) resetStick();
  paused = snapshot.isPaused;
  pauseButton.setAttribute('aria-pressed', String(paused));
  setText(pauseButton, paused ? 'Resume' : 'Pause');
  showMessage(paused ? 'Flight paused. Select Resume or press P to continue.' : '');
  setText(fields.speed, snapshot.speedKnots);
  setText(fields.heading, String(snapshot.headingDeg).padStart(3, '0'));
  setText(fields.altitude, snapshot.altitudeMeters);
  setText(fields.weather, `${snapshot.weatherLabel.toUpperCase()} / ${snapshot.timeOfDayLabel.toUpperCase()} · THR ${snapshot.throttlePct}%`);
  setText(fields.weapons, `MSL ${snapshot.missileRefillRemaining ? `${snapshot.missileRefillRemaining}s` : snapshot.normalMissiles} · SPC ${snapshot.specialCooldownRemaining ? `${snapshot.specialCooldownRemaining}s` : 'READY'}`);
  setText(fields.health, `HULL ${Math.round(100 * snapshot.health / snapshot.maxHealth)}%`);
  setText(fields.score, `SCORE ${snapshot.score.toLocaleString()} · ${snapshot.kills} DOWN`);
  setText(fields.warning, snapshot.respawning ? `Re-entering airspace in ${Math.ceil(snapshot.respawnTimer)}s` : snapshot.missileIncoming ? 'MISSILE INCOMING' : '');
  missileButton.disabled = paused || snapshot.respawning || snapshot.normalMissiles <= 0;
  specialButton.disabled = paused || snapshot.respawning || snapshot.specialCooldownRemaining > 0;

  const currentTargets = new Set<string>();
  for (const target of snapshot.visibleTargets) {
    if (!target.onScreen) continue;
    currentTargets.add(target.id);
    let marker = markers.get(target.id);
    if (!marker) {
      marker = document.createElement('button');
      marker.className = 'target-marker';
      marker.type = 'button';
      marker.tabIndex = -1;
      marker.setAttribute('aria-label', `Lock onto ${target.name}`);
      marker.addEventListener('click', () => {
        if (!paused) engine?.selectTarget(target.id);
        canvasHost.focus();
      });
      marker.append(document.createElement('span'));
      markers.set(target.id, marker);
      targets.append(marker);
    }
    marker.classList.toggle('locked', target.isLocked);
    marker.style.left = `${target.screenX * 100}%`;
    marker.style.top = `${target.screenY * 100}%`;
    setText(marker.firstElementChild!, `${target.distance} M`);
  }
  for (const [id, marker] of markers) {
    if (currentTargets.has(id)) continue;
    marker.remove();
    markers.delete(id);
  }
}

function setFlightActions(enabled: boolean) {
  pauseButton.disabled = cameraButton.disabled = soundButton.disabled = !enabled;
  setText(pauseButton, 'Pause');
  pauseButton.setAttribute('aria-pressed', 'false');
}

function updateSoundButton() {
  soundButton.setAttribute('aria-pressed', String(muted));
  setText(soundButton, muted ? 'Unmute' : 'Mute');
}

function cleanFlight() {
  engine?.dispose();
  engine = null;
  sound?.dispose();
  sound = null;
  paused = false;
  canvasHost.replaceChildren();
  targets.replaceChildren();
  markers.clear();
  flightHud.hidden = true;
  setFlightActions(false);
  resetStick();
}

function exitFlight() {
  session++;
  cleanFlight();
  flight.hidden = true;
  document.body.classList.remove('flight-open');
  pageSections.forEach((section) => { section.inert = false; });
  launchTrigger?.focus({ preventScroll: true });
  launchTrigger = null;
}

async function launchFlight(trigger: HTMLButtonElement) {
  if (!flight.hidden) return;
  const flightSession = ++session;
  const aircraft = selected;
  const conditions = weather.value as WeatherMode;
  launchTrigger = trigger;
  flight.hidden = false;
  pageSections.forEach((section) => { section.inert = true; });
  document.body.classList.add('flight-open');
  setText(element('flight-aircraft'), getAircraftSpec(aircraft).name);
  showMessage('Preparing flight…');
  setFlightActions(false);
  updateSoundButton();
  exitButton.focus();
  sound = new SoundEngine();
  sound.setMuted(muted);
  sound.unlock();

  try {
    const [{ FlightEngine: Engine }] = await Promise.all([
      import('./FlightEngine'),
      new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    ]);
    if (session !== flightSession || !sound) return;
    engine = new Engine({
      container: canvasHost,
      jetId: aircraft,
      paintId: defaults.selectedPaints[aircraft],
      upgrades: defaults.upgrades[aircraft],
      weatherMode: conditions,
      sound,
      onHudUpdate: updateHud,
      onRewardEarned: () => {},
    });
    canvasHost.querySelector('canvas')?.addEventListener('webglcontextlost', () => {
      if (session !== flightSession) return;
      cleanFlight();
      showMessage('The graphics connection was lost. Exit the flight and launch again to retry.');
      exitButton.focus();
    }, { once: true });
    setFlightActions(true);
    canvasHost.focus();
  } catch {
    if (session !== flightSession) return;
    cleanFlight();
    showMessage('The simulator couldn’t start. Make sure WebGL 2 and hardware acceleration are enabled, or try another browser.');
    exitButton.focus();
  }
}

launchButtons.forEach((button) => button.addEventListener('click', () => { void launchFlight(button); }));
exitButton.addEventListener('click', exitFlight);
cameraButton.addEventListener('click', () => engine?.cycleCamera());
pauseButton.addEventListener('click', () => engine?.setPaused(!paused));
soundButton.addEventListener('click', () => {
  muted = !muted;
  sound?.setMuted(muted);
  updateSoundButton();
});
missileButton.addEventListener('click', () => engine?.fireNormalMissile());
specialButton.addEventListener('click', () => engine?.fireSpecialMissile());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !flight.hidden && !engine) exitFlight();
});

let activeStick: number | null = null;

function moveStick(event: PointerEvent) {
  if (!engine || paused || event.pointerId !== activeStick) return;
  const box = stick.getBoundingClientRect();
  const deltaX = event.clientX - box.left - box.width / 2;
  const deltaY = event.clientY - box.top - box.height / 2;
  const radius = box.width / 3;
  const scale = Math.max(radius, Math.hypot(deltaX, deltaY));
  engine.input.joyX = deltaX / scale;
  engine.input.joyY = -deltaY / scale;
  stick.style.setProperty('--stick-x', `${engine.input.joyX * radius}px`);
  stick.style.setProperty('--stick-y', `${-engine.input.joyY * radius}px`);
}

function resetStick() {
  activeStick = null;
  if (engine) engine.input.joyX = engine.input.joyY = 0;
  stick.style.removeProperty('--stick-x');
  stick.style.removeProperty('--stick-y');
}

stick.addEventListener('pointerdown', (event) => {
  if (!engine || paused || activeStick !== null) return;
  activeStick = event.pointerId;
  stick.setPointerCapture(event.pointerId);
  moveStick(event);
});
stick.addEventListener('pointermove', moveStick);
stick.addEventListener('lostpointercapture', (event) => {
  if (event.pointerId === activeStick) resetStick();
});
window.addEventListener('blur', resetStick);

type HeldControl = keyof Pick<FlightInputState, 'accelerating' | 'decelerating' | 'firingGun'>;
document.querySelectorAll<HTMLButtonElement>('[data-hold]').forEach((button) => {
  const action = button.dataset.hold as HeldControl;
  button.addEventListener('pointerdown', (event) => {
    if (!engine || paused) return;
    button.setPointerCapture(event.pointerId);
    engine.input[action] = true;
  });
  button.addEventListener('lostpointercapture', () => {
    if (engine) engine.input[action] = false;
  });
});
