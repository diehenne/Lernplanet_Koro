import { nextTask, recordResult } from '../core/adaptive';
import { makeChoices, pick } from '../core/generator';
import { earn } from '../core/money';
import { areaLevel, ENGLISH_KINDS, levelRiddle, makeRiddle, RIDDLE_KINDS, type RiddleKind } from '../core/riddles';
import { rupeeReward } from '../core/shop';
import { MAX_STARS, OP_SYMBOL, type Op, type Profile } from '../core/types';
import { de } from '../i18n/de';
import { rewardChips } from './coins';
import { speakEnglish } from './english';
import { sfx } from './sfx';
import { speak } from './speech';

export interface CampfireSpec {
  root: HTMLElement;
  profile: Profile;
  op: Op;
  save: () => void;
  onChange: () => void;
  onClose: () => void;
  onTime?: (mode: 'day' | 'golden' | 'night') => void;
}

const CAMPFIRE_KINDS: RiddleKind[] = [...RIDDLE_KINDS, ...ENGLISH_KINDS, 'german', 'general', 'puzzle'];

/** Fragen am Lagerfeuer: Mischung aus Mathe und Rätseln/Wissen; sicher vor Monstern. */
export function openCampfire(spec: CampfireSpec): void {
  const p = spec.profile;
  const rng = Math.random;
  const avgLvl = Math.round(['english', 'german', 'general', 'puzzle'].reduce((a, id) => a + areaLevel(p, id), 0) / 4);
  let solved = 0;
  let firstCount = 0;
  let closed = false;
  let nextTimer: number | undefined;

  const close = (): void => {
    closed = true;
    clearTimeout(nextTimer);
    spec.root.innerHTML = '';
    spec.onClose();
  };

  const ask = (): void => {
    if (closed) return;
    // Abwechselnd Mathe und bunte Wissens-/Rätselfragen
    const askMath = solved % 2 === 0;
    let prompt: string;
    let options: string[];
    let answer: number;
    let explain: string;
    let enText: string | undefined;
    let mathTask: ReturnType<typeof nextTask> | null = null;

    if (askMath) {
      mathTask = nextTask(p, spec.op);
      const choices = makeChoices(mathTask, 4);
      prompt = `${mathTask.a} ${OP_SYMBOL[mathTask.op]} ${mathTask.b} = ?`;
      options = choices.map(String);
      answer = choices.indexOf(mathTask.answer);
      explain = `${mathTask.a} ${OP_SYMBOL[mathTask.op]} ${mathTask.b} = ${mathTask.answer}`;
    } else {
      const r = levelRiddle(makeRiddle(pick(rng, CAMPFIRE_KINDS), rng, avgLvl), avgLvl, rng);
      prompt = r.prompt;
      options = r.options;
      answer = r.answer;
      explain = r.hint;
      enText = r.en;
    }

    let firstTry = true;
    const badge = solved > 0 ? ` <small>✅ ${solved}</small>` : '';
    spec.root.innerHTML = `<div class="panel center talk"><div class="speaker">🔥</div>
      <h2>${de.campfire.title}${badge}</h2>
      <p class="story">${de.campfire.safe}</p>
      <p class="task-big">${prompt}${enText ? ' <button class="alt say" id="say">🔊</button>' : ''}</p>
      <div class="choices">${options.map((o, i) => `<button data-i="${i}">${o}</button>`).join('')}</div>
      <p class="hint" id="hint">&nbsp;</p>
      ${spec.onTime ? `<div class="time-row">
        <button class="alt" data-time="day">☀️ Tag</button>
        <button class="alt" data-time="golden">🌅 Abendrot</button>
        <button class="alt" data-time="night">🌙 Nacht</button>
      </div>` : ''}
      <div><button class="alt" id="close">${de.campfire.leave}</button></div></div>`;

    document.getElementById('close')!.addEventListener('click', close);
    spec.root.querySelectorAll<HTMLButtonElement>('[data-time]').forEach((b) =>
      b.addEventListener('click', () => {
        sfx('equip');
        spec.onTime?.(b.dataset.time as 'day' | 'golden' | 'night');
        close();
      }),
    );
    document.getElementById('say')?.addEventListener('click', () => speakEnglish(enText!));
    if (mathTask) void speak(de.calcQ(mathTask.a, mathTask.op, mathTask.b));

    const hint = document.getElementById('hint')!;
    spec.root.querySelectorAll<HTMLButtonElement>('.choices button').forEach((b) =>
      b.addEventListener('click', () => {
        if (Number(b.dataset.i) !== answer) {
          firstTry = false;
          sfx('nope');
          b.disabled = true;
          b.classList.add('wrong');
          hint.textContent = de.tryAgainShort;
          void speak(de.tryAgainShort);
          return;
        }
        b.classList.add('right');
        sfx('correct');
        if (enText) speakEnglish(enText);
        spec.root.querySelectorAll<HTMLButtonElement>('.choices button').forEach((x) => (x.disabled = true));

        solved++;
        const starsBefore = p.stars;
        let reward: number;
        if (mathTask) {
          if (firstTry) recordResult(p, mathTask, true);
          reward = rupeeReward(mathTask.level, firstTry);
        } else {
          reward = firstTry ? 2 : 1;
        }
        earn(p, reward);
        if (firstTry) {
          firstCount++;
          if (firstCount % 3 === 0 && p.stars === starsBefore && p.stars < MAX_STARS) p.stars++;
        }
        const gotStar = p.stars > starsBefore;
        spec.save();
        spec.onChange();

        hint.innerHTML = `${de.riddle.right} ${explain} · ${rewardChips(reward)}${gotStar ? ' · +1 ⭐' : ''}`;
        void speak(pick(rng, de.great));
        nextTimer = window.setTimeout(ask, 1600);
      }),
    );
  };

  ask();
}
