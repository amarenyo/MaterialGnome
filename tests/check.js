import {PlaybackPosition} from '../capsule/playback-position.js';
import {mediaLabels} from '../capsule/metadata.js';
import {Levels, MeterMotion} from '../capsule/levels.js';
import {artworkFade, capsuleLayout, coverBox, panelLayout} from '../capsule/capsule-layout.js';
import {MotionValue} from '../motion/motion-value.js';
import {AppSwipe} from '../motion/app-swipe.js';
import {pinchAction} from '../motion/pinch.js';

function check(condition, message) {
    if (!condition)
        throw new Error(message);
}

// The same status changes arrive for the capsule and the player's own UI.
for (const drift of [false, true]) {
    const clock = new PlaybackPosition();
    const sec = 1_000_000;
    clock.pause(0);
    clock.sample(73 * sec, 0);
    clock.resume(5 * sec);
    clock.sample((drift ? 78 : 73) * sec, 5 * sec);
    check(clock.value === 73 * sec, 'pause time excluded');
    clock.sample((drift ? 80 : 75) * sec, 7 * sec);
    check(clock.value === 75 * sec, 'progress after resume');
    clock.pause(8 * sec);
    clock.sample((drift ? 81 : 76) * sec, 8 * sec);
    clock.resume(11 * sec);
    clock.sample((drift ? 84 : 76) * sec, 11 * sec);
    check(clock.value === 76 * sec, 'repeated pause');
    clock.sample(77 * sec, 12 * sec);
    check(clock.value === 77 * sec, 'player resynchronised');
    clock.pause(13 * sec);
    clock.seek(20 * sec, 14 * sec);
    clock.resume(16 * sec);
    clock.sample(20 * sec, 16 * sec);
    check(clock.value === 20 * sec, 'seek while paused');
}

const cx = b => b[0] + b[2] / 2;
const cy = b => b[1] + b[3] / 2;
const equal = (a, b) => Math.abs(a - b) < 1e-6;
for (const scale of [0.75, 1]) {
    for (const media of [true, false]) {
        for (let i = 0; i <= 100; i++) {
            const l = capsuleLayout(i / 100, 196, scale, media);
            const {previous, next, toggle, art, title} = l;
            check(equal(cx(previous) + cx(next), 2 * cx(toggle)), 'control symmetry');
            check(equal(cy(previous), cy(toggle)) && equal(cy(next), cy(toggle)), 'control row');
            if (i === 0) {
                check(cy(art) === 16 && l.clockOpacity === 255, 'clock baseline');
                check(l.detailOpacity === 0, 'no compact controls');
            }
            if (media && i === 100)
                check(equal(cx(toggle), l.width / 2) && equal(cx(art), cx(toggle)), 'centre');
            for (const b of [art, title, ...(media ? [toggle] : []),
                ...(media && l.detailOpacity ? [next, previous, l.seek, l.state] : [])]) {
                check(b[0] >= 0 && b[1] >= 0 && b[0] + b[2] <= l.width + 0.01 &&
                    b[1] + b[3] <= l.height + 0.01, 'bounds ' + i + ' ' + b);
            }
        }
    }
}

for (const aspect of [1, 16 / 9, 9 / 16, 4 / 3, 2.4]) {
    for (let i = 0; i <= 100; i++) {
        const l = capsuleLayout(i / 100, 196, 1, true, aspect);
        const [, , width, height] = l.art;
        for (const [w, h] of [[width, height], [l.width, l.height]]) {
            const box = coverBox(w, h, aspect);
            check(equal(box[2] / box[3], aspect), 'undistorted texture');
            check(box[0] <= 1e-6 && box[1] <= 1e-6, 'no letterboxing');
            check(equal(cx(box), w / 2) && equal(cy(box), h / 2), 'centred crop');
        }
        if (i === 0)
            check(width === 24 && height === 24 && l.backdropOpacity > 0, 'panel circle');
        if (i === 100)
            check(equal(width / height, aspect) && equal(cx(l.art), l.width / 2), 'open thumbnail');
    }
}

for (const height of [24, 32, 40]) {
    const off = panelLayout(100, height, 0);
    const on = panelLayout(100, height, 1);
    check(on.width > off.width && off.opacity === 0, 'expand on playback');
    const panel = capsuleLayout(0, on.width, 1, true, 1, height);
    check(panel.height === height && cy(panel.art) === height / 2, 'match panel height');
    check(cx(panel.art) + cx(panel.toggle) === panel.width, 'balanced sides');
}

for (const [index, frequency] of [70, 850, 5800].entries()) {
    const levels = new Levels();
    const wave = Int16Array.from({length: 640}, (_, i) =>
        1200 * Math.sin(2 * Math.PI * frequency * i / 16000));
    const result = levels.sample(wave);
    check(result[index] === Math.max(...result) && result[index] > 0, 'audio band');
    levels.sample(new Int16Array(640));
    check(levels.sample(new Int16Array(16000)).every(v => v < 0.01), 'decay to silence');
}

const spring = new MotionValue();
spring.animateTo(1);
spring.advance(60);
const before = [spring.position, spring.velocity];
spring.animateTo(0);
check(spring.position === before[0] && spring.velocity === before[1], 'interruption');
spring.setReducedMotion(true);
check(spring.position === 0 && spring.state === 'idle', 'reduced motion');
spring.animateTo(1);
check(spring.position === 1, 'immediate completion');

for (const [count, scale, action] of [
    [3, 1.4, 'new-tab'], [3, 0.7, 'close-tab'], [4, 1.4, 'new-window'],
    [4, 0.7, 'close-window'], [3, 1.1, null], [2, 0.5, null], [4, NaN, null],
])
    check(pinchAction(count, scale) === action, 'pinch');

for (const direction of [-1, 1]) {
    const swipe = new AppSwipe();
    swipe.begin(3, 0);
    for (let i = 1; i <= 8; i++)
        swipe.update(12 * direction, 0, i * 20);
    check(swipe.end(170, false) === direction, 'switch');
    swipe.begin(4, 200);
    check(swipe.update(120, 0, 230) === null, 'workspace passthrough');
    swipe.begin(3, 300);
    check(swipe.update(0, 80, 350) === null, 'overview passthrough');
    swipe.begin(3, 400);
    swipe.update(100, 0, 450);
    check(swipe.end(460, true) === 0, 'cancel');
    swipe.begin(3, 500);
    check(swipe.update(direction * 16, 0, 510) === direction, 'immediate selection');
    check(swipe.update(direction * 90, 0, 515) === 2 * direction, 'second selection');
    check(swipe.update(-direction * 5, 0, 520) === 2 * direction, 'jitter');
    check(swipe.update(-direction * 10, 0, 525) === direction, 'reverse');
    check(swipe.end(526, false) === direction, 'release keeps highlight');
}

const meter = new MeterMotion();
meter.target([1, 0.5, 0.2]);
const rise = meter.advance(60)[0];
check(rise > 0 && rise < 1, 'play ramps up');
meter.advance(500);
meter.target([0, 0, 0]);
const falling = meter.advance(70)[0];
check(falling > 0 && falling < 1, 'pause settles gradually');
meter.target([1, 0.5, 0.2]);
check(meter.advance(0)[0] === falling, 'resume preserves current height');
meter.advance(500);
meter.target([0, 0, 0]);
check(meter.advance(600).every(v => v === 0) && meter.idle, 'stops repainting at zero');
meter.target([1, 1, 1], true);
meter.target([0, 0, 0], true);
check(meter.idle && meter.advance(0)[0] === 0, 'immediate reduced motion');

for (let i = 0; i <= 100; i++) {
    const fade = artworkFade(i / 100, 130, true);
    const combined = fade.next + fade.previous * (1 - fade.next / 255);
    check(Math.abs(combined - 130) < 1, 'constant blur strength');
}
check(artworkFade(0.25, 130, true).cover > 0.98, 'cover leads tint');
check(mediaLabels('Track', ['A', 'B'], [], 'Album').subtitle === 'A, B · Album', 'artist and album');
check(mediaLabels('Track', [], ['A'], '').subtitle === 'A', 'album artist fallback');
check(mediaLabels('Track', null, null, 'Album').subtitle === 'Album', 'album only');
check(mediaLabels('Track', [], [], '').subtitle === '', 'no fake status');
check(mediaLabels().title === 'Medien', 'generic fallback');
print('Layout, motion, gestures, audio and metadata checks passed');
