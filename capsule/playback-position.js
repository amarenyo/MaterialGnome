// MPRIS positions and monotonic timestamps are both in microseconds.
export class PlaybackPosition {
    value = 0;
    #sampleTime = null;
    #pausedAt = null;
    #resume = null;
    #offset = 0;
    #rate = 1;

    pause(now) {
        this.#pausedAt = now;
        this.#resume = null;
    }

    resume(now) {
        if (this.#pausedAt !== null && this.#sampleTime !== null) {
            this.#resume = {at: now, gap: (now - this.#pausedAt) * this.#rate};
        }
        this.#pausedAt = null;
    }

    seek(value, now) {
        this.value = value;
        this.#sampleTime = now;
        this.#offset = 0;
        this.#resume = null;
        if (this.#pausedAt !== null)
            this.#pausedAt = now;
    }

    sample(raw, now, rate = 1) {
        const elapsed = this.#sampleTime === null ? 0 : now - this.#sampleTime;
        let expected = this.value + elapsed * this.#rate;
        if (this.#resume) {
            const {at, gap} = this.#resume;
            this.#resume = null;
            expected = this.value + (now - at) * rate;
            // Firefox can keep advancing Position while PlaybackStatus is
            // Paused. Only discount a jump consistent with the pause length.
            const jump = raw - this.#offset - expected;
            if (jump > 500_000 && Math.abs(jump - gap) < Math.min(jump, 1_100_000)) {
                this.#offset = raw - expected;
            }
        }
        // A corrected player clock or a discontinuity supersedes our offset.
        const error = Math.abs(raw - this.#offset - expected);
        if (this.#offset && (error > 1_500_000 || Math.abs(raw - expected) < error))
            this.#offset = 0;
        this.value = Math.max(0, raw - this.#offset);
        this.#sampleTime = now;
        this.#rate = rate;
    }
}
