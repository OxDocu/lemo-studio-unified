import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MOTION_MAX_DURATION_SECONDS,
  MOTION_MIN_DURATION_SECONDS,
  isMotionDurationAllowed,
} from '../src/lib/motionModes.ts'

test('motion duration window is 10-60 seconds', () => {
  assert.equal(MOTION_MIN_DURATION_SECONDS, 10)
  assert.equal(MOTION_MAX_DURATION_SECONDS, 60)
})

test('voice-synced 27 seconds passes motion validation', () => {
  assert.equal(isMotionDurationAllowed(27), true)
  assert.equal(isMotionDurationAllowed(27.0), true)
})

test('boundaries pass, outside and non-finite fail', () => {
  assert.equal(isMotionDurationAllowed(10), true)
  assert.equal(isMotionDurationAllowed(60), true)
  assert.equal(isMotionDurationAllowed(15), true)
  assert.equal(isMotionDurationAllowed(25), true)
  assert.equal(isMotionDurationAllowed(9.9), false)
  assert.equal(isMotionDurationAllowed(60.1), false)
  assert.equal(isMotionDurationAllowed(Number.NaN), false)
  assert.equal(isMotionDurationAllowed(Number.POSITIVE_INFINITY), false)
})
