import test from 'node:test'
import assert from 'node:assert/strict'
import { barcode, readLabel, isPatientCode } from '../app/barcode.ts'
import { ageAt, reference, methods, sections } from '../app/reference.ts'
import { activeTests, simulate } from '../app/model.ts'

test('Code 128 B patient label round trip, reverse scan, corruption and token exclusion', () => {
  const id = 'HN-ABCD1234EF567890'
  const { width, bars } = barcode(id)
  assert.equal(width, 268)
  assert.equal(isPatientCode('HN-' + 'a'.repeat(48)), false)
  const scan = (reverse = false, missing = false) => {
    const pixels = new Uint8ClampedArray(width * 3 * 4).fill(255)
    for (const [i, [x, w]] of bars.entries()) {
      if (i === 12 && missing) continue
      const start = (reverse ? width - x - w : x) * 3
      pixels.fill(0, start * 4, (start + w * 3) * 4)
    }
    return readLabel(pixels, width * 3, 1)
  }
  assert.equal(scan(), id)
  assert.equal(scan(true), id)
  assert.equal(scan(false, true), undefined)
})
test('Reference boundaries, age, sex, assumed fasting context and mixed pressure', () => {
  const flag = (i, v, d) => reference(i, v, d).flag
  assert.equal(ageAt('2007-08-26', Date.parse('2025-08-25')), 17)
  assert.equal(ageAt('2007-08-26', Date.parse('2025-08-26')), 18)
  assert.equal(flag(4, '13', { sex: 'Female' }), 'In range')
  assert.equal(flag(4, '13', { sex: 'Male' }), 'Low')
  assert.equal(flag(4, '13'), 'Unrated')
  assert.equal(flag(0, '55', { age: 17 }), 'Unrated')
  assert.equal(flag(2, '95'), 'In range')
  assert.equal(flag(1, '122/58'), 'High & low')
  assert.equal(flag(3, '70'), 'In range')
  assert.match(reference(3, '70').limit, /fasting/)
  assert.equal(flag(5, '200'), 'High')
  assert.equal(flag(8, '5'), 'High')
  assert.equal(flag(9, '36.4'), 'Low')
  assert.equal(flag(11, '46.8'), 'In range')
  assert.equal(flag(10, 'invalid', { sex: 'Male' }), 'Unrated')
})
test('All 11 choices keep their original indexes, section and method. Old reports remain readable', () => {
  assert.deepEqual(activeTests, [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11])
  const values = simulate(activeTests, true)
  const ids = sections(values)
    .flatMap((g) => g.ids)
    .sort((a, b) => a - b)
  assert.deepEqual(ids, activeTests)
  for (const id of ids) assert.ok(methods[id])
  assert.equal(reference(6, '135').name, 'Triglycerides')
  assert.equal(reference(7, '5.6').name, 'Uric acid')
})
test('All methods have an example interval when demographic context is supplied', () => {
  const values = simulate(activeTests)
  for (const i of activeTests)
    assert.notEqual(
      reference(i, values[i], { age: 25, sex: 'Female' }).flag,
      'Unrated',
    )
})
