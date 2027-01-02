import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseDay, civilDay, quickChoices, validTime } from '../src/window/date-picker-values.ts';

process.env.TZ = 'America/Los_Angeles';

test('quick choices roll across the month and year in local time', () => {
  assert.equal(new Map(quickChoices(new Date(2027, 0, 31, 10), true)).get('tomorrow'), '2027-02-01T09:00');
  const now = new Date(2027, 11, 31, 18, 59);
  const timed = new Map(quickChoices(now, true));
  assert.equal(timed.get('tonight'), '2027-12-31T19:00');
  assert.equal(timed.get('tomorrow'), '2028-01-01T09:00');
  assert.equal(timed.has('weekend'), false);
  assert.equal(timed.get('nextWeek'), '2028-01-03T09:00');
  assert.equal(new Map(quickChoices(now, false)).get('tomorrow'), '2028-01-01');
  assert.equal(new Map(quickChoices(new Date(2027, 11, 31, 23, 30), true)).has('tonight'), false);
});

test('weekend is Saturday and the next working week starts Monday, with duplicate shortcuts removed', () => {
  const choices = (date, withTime = true) => new Map(quickChoices(new Date(date), withTime));
  assert.equal(choices('2027-01-07T08:00').get('weekend'), '2027-01-09T09:00');
  assert.equal(choices('2027-01-08T08:00').has('weekend'), false);
  assert.equal(choices('2027-01-09T08:00').has('weekend'), false);
  assert.equal(choices('2027-01-09T08:00').get('nextWeek'), '2027-01-11T09:00');
  const sunday = choices('2027-01-10T08:00');
  assert.equal(sunday.has('weekend'), false);
  assert.equal(sunday.has('nextWeek'), false);
  assert.equal(sunday.get('tomorrow'), '2027-01-11T09:00');
  assert.equal(choices('2027-01-10T08:00', false).has('nextWeek'), false);
  assert.equal(choices('2027-01-11T08:00').get('nextWeek'), '2027-01-18T09:00');
});

test('the clock change skips the default gap and rejects an explicitly chosen missing time', () => {
  const now = new Date(2027, 2, 14, 1, 30);
  const sunday = civilDay('2027-03-14');
  assert.equal(chooseDay(sunday, '', now, true), '2027-03-14T03:00');
  const moved = chooseDay(sunday, '2027-03-13T02:35', now, true);
  assert.equal(moved, '2027-03-14T02:35');
  assert.equal(validTime(moved), undefined);
  assert.equal(validTime('2027-03-14T03:00'), '2027-03-14T10:00:00.000Z');
});