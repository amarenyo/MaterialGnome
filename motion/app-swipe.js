import {AdaptiveFilter} from './adaptive-filter.js';

const AXIS_THRESHOLD = 16;
const FIRST_STEP = 48;
const NEXT_STEP = 72;
const PROJECTION_SECONDS = 0.06;

function offsetForDistance(distance) {
    const magnitude = Math.abs(distance);
    if (magnitude < FIRST_STEP)
        return 0;
    return Math.sign(distance) * (1 + Math.floor((magnitude - FIRST_STEP) / NEXT_STEP));
}

// Match GNOME's axis decision so that a vertical overview swipe can pass through.
export class AppSwipe {
    #filter = new AdaptiveFilter();
    #state = 'ignored';
    #horizontal;
    #vertical;
    #timestamp;

    get claimed() {
        return this.#state === 'horizontal';
    }

    begin(fingers, timestampMs) {
        this.#horizontal = 0;
        this.#vertical = 0;
        this.#timestamp = timestampMs;
        this.#filter.reset(0, timestampMs);
        this.#state = fingers === 3 ? 'pending' : 'ignored';
    }

    update(dx, dy, timestampMs) {
        if (this.#state === 'ignored')
            return null;

        this.#horizontal += dx;
        this.#vertical += dy;
        this.#timestamp = Math.max(this.#timestamp, timestampMs);
        this.#filter.sample(this.#horizontal, this.#timestamp);

        if (this.#state === 'pending') {
            if (Math.hypot(this.#horizontal, this.#vertical) < AXIS_THRESHOLD)
                return null;

            if (Math.abs(this.#horizontal) <= Math.abs(this.#vertical)) {
                this.#state = 'ignored';
                return null;
            }

            this.#state = 'horizontal';
        }

        return offsetForDistance(this.#filter.value);
    }

    end(timestampMs, cancelled) {
        const claimed = this.claimed;
        this.#state = 'ignored';
        if (!claimed || cancelled)
            return 0;

        const velocity = this.#filter.velocityAt(Math.max(this.#timestamp, timestampMs));
        // A flick can confirm a short swipe without skipping additional apps
        // or choosing the opposite direction while the user is reversing.
        const position = this.#filter.value;
        const offset = offsetForDistance(position);
        if (offset !== 0 || position * velocity <= 0)
            return offset;

        return Math.abs(position + velocity * PROJECTION_SECONDS) >= FIRST_STEP
            ? Math.sign(position)
            : 0;
    }
}
