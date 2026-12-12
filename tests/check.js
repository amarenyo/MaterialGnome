import {capsuleLayout, coverBox} from '../capsule/capsule-layout.js';
import {MotionValue} from '../motion/motion-value.js';
import {AppSwipe} from '../motion/app-swipe.js';
import {pinchAction} from '../motion/pinch.js';

function check(condition, message) {
    if (!condition)
        throw new Error(message);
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
                check([art, title, toggle].every(b => cy(b) === 12), 'panel baseline');
                check(l.titleScale === 1 && title.every(Number.isInteger), 'native panel text');
                check(l.width - toggle[0] - toggle[2] === toggle[1] &&
                    toggle[1] === 2 && toggle[2] === toggle[3], 'uniform button inset');
                check((toggle[2] - l.playIconSize) % 2 === 0, 'pixel-aligned icon');
                if (media)
                    check(toggle[0] - title[0] - title[2] === title[0] - art[0] - art[2],
                        'equal title gaps');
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
            check(width === 20 && height === 20 && !l.backdropOpacity, 'panel circle');
        if (i === 100)
            check(equal(width / height, aspect) && equal(cx(l.art), l.width / 2), 'open thumbnail');
    }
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
}
print('Layout, motion and gesture checks passed');
