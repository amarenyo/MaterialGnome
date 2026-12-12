import {AdaptiveFilter} from './adaptive-filter.js';
import {stepSpring} from './spring.js';

function finite(value, name) {
    if (!Number.isFinite(value))
        throw new RangeError(`${name} must be finite`);
    return value;
}

function positive(value, name) {
    if (finite(value, name) <= 0)
        throw new RangeError(`${name} must be positive`);
    return value;
}

export class MotionValue {
    #position;
    #velocity = 0;
    #target;
    #state = 'idle';
    #reducedMotion;
    #angularFrequency;
    #dampingRatio;
    #positionTolerance;
    #velocityTolerance;
    #filter;

    constructor(position = 0, {
        angularFrequency = 22,
        dampingRatio = 1,
        positionTolerance = 0.05,
        velocityTolerance = 0.5,
        reducedMotion = false,
        filter,
    } = {}) {
        this.#position = this.#target = finite(position, 'Position');
        this.#angularFrequency = positive(angularFrequency, 'Angular frequency');
        this.#dampingRatio = positive(dampingRatio, 'Damping ratio');
        this.#positionTolerance = positive(positionTolerance, 'Position tolerance');
        this.#velocityTolerance = positive(velocityTolerance, 'Velocity tolerance');
        this.#reducedMotion = reducedMotion;
        this.#filter = new AdaptiveFilter(filter);
    }

    get position() {
        return this.#position;
    }

    get velocity() {
        return this.#velocity;
    }

    get state() {
        return this.#state;
    }

    setReducedMotion(reducedMotion) {
        this.#reducedMotion = reducedMotion;
        if (reducedMotion && this.#state === 'spring')
            this.jumpTo(this.#target);
    }

    jumpTo(position) {
        this.#position = this.#target = finite(position, 'Position');
        this.#velocity = 0;
        this.#state = 'idle';
    }

    cancel() {
        this.jumpTo(this.#position);
    }

    animateTo(target) {
        finite(target, 'Target');
        if (this.#reducedMotion ||
            (target === this.#position && this.#velocity === 0)) {
            this.jumpTo(target);
            return;
        }
        this.#target = target;
        this.#state = 'spring';
    }

    beginTracking(timestampMs) {
        this.#filter.reset(this.#position, timestampMs);
        this.#state = 'tracking';
        this.#velocity = 0;
    }

    track(position, timestampMs) {
        if (this.#state !== 'tracking' || !this.#filter.sample(position, timestampMs))
            return false;
        this.#position = this.#filter.value;
        this.#velocity = this.#filter.velocityAt(timestampMs);
        return true;
    }

    releaseTo(target, timestampMs) {
        if (this.#state !== 'tracking')
            throw new Error('Start tracking before releasing');
        finite(target, 'Target');
        this.#velocity = this.#filter.velocityAt(timestampMs);
        this.animateTo(target);
    }

    advance(elapsedMs) {
        if (finite(elapsedMs, 'Elapsed time') < 0)
            throw new RangeError('Elapsed time must be nonnegative');
        if (this.#state !== 'spring' || elapsedMs === 0)
            return this.#position;

        const {offset, velocity} = stepSpring(
            this.#position - this.#target, this.#velocity, elapsedMs / 1000,
            this.#angularFrequency, this.#dampingRatio);
        // Bound future displacement with the remaining spring energy. This keeps
        // a turning point near the target from causing a premature snap.
        const amplitude = Math.hypot(offset, velocity / this.#angularFrequency);
        if (amplitude <= this.#positionTolerance &&
            amplitude * this.#angularFrequency <= this.#velocityTolerance) {
            this.jumpTo(this.#target);
        } else {
            this.#position = this.#target + offset;
            this.#velocity = velocity;
        }
        return this.#position;
    }
}
