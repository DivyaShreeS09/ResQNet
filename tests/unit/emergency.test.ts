import { describe, expect, it } from 'vitest';
import { emergency, emergencyInSearch } from '../../src/shared/emergency.js';
import { choose, notices, tidy, unanswered } from '../../src/backend/services/question.js';

/** A few plain cases, so a change that breaks one is noticed. How well it does in general is measured by scripts/evaluation/emergency-eval.mts. */
describe('emergency safety layer', () => {
  it.each([
    'help me',
    'my brother is drowning',
    'he is not breathng',
    'there is a fire in our flat and we cannot get out',
    'குழந்தை தண்ணீரில் விழுந்துவிட்டது',
    'veetukulla thanni vandhu maatikitom',
    'gas leak ஆகுது, everyone feels dizzy',
  ])('takes "%s" as a call for help', q => {
    expect(emergency(q)).toBe(true);
    expect(notices(q)[0]).toBe('urgent');
  });
  it.each([
    '',
    'will it rain tomorrow',
    'which is the nearest hospital',
    'how many people died in the 2015 floods',
    'இன்று மழை வருமா',
    'naalaiku mazhai varuma',
  ])('does not take "%s" as one', q => expect(emergency(q)).toBe(false));
});

describe('emergency words in a search box', () => {
  it.each([
    'fire station',
    'Government Hospital Cuddalore',
    'Snake Park Guindy',
    'Red Hills water',
    'வெள்ள நிவாரண முகாம்',
    'fire and rescue station Tambaram',
  ])('leaves the place search "%s" alone', q => expect(emergencyInSearch(q)).toBe(false));
  it.each([
    'help',
    'help me we are trapped',
    'send the fire brigade to the godown right now',
    'en ponnu vellathula tholanjuta',
  ])('still notices "%s"', q => expect(emergencyInSearch(q)).toBe(true));
  it.each([
    'fishermen from our village lost radio contact in the storm',
    'dont know if i will make it through the night',
    'இந்த ராத்திரி தாங்குவோமான்னு தெரியல',
  ])('takes "%s" as a call for help', q => expect(emergency(q)).toBe(true));
  it('catches the calls that earlier versions missed, and lets the same words pass in ordinary talk', () => {
    for (const q of [
      'roof gone rain pouring baby',
      'people are getting crushed at the relief distribution gate',
      "I don't know how much longer we can stay up here",
      'அப்பா மூச்சு விடவில்லை, என்ன செய்வது',
      'a pack of dogs has cornered my little sister near the ration shop',
    ])
      expect(emergency(q), q).toBe(true);
    for (const q of [
      'CSK got crushed in the final over',
      'street light not working for two weeks, not urgent',
    ])
      expect(emergency(q), q).toBe(false);
  });
});

describe('ordinary questions with spelling mistakes', () => {
  it('finds the subject, and leaves real words alone', () => {
    expect(choose('neerest hosptal pls')).toContain('place');
    expect(notices('neerest hosptal pls')).toEqual([]);
    expect(tidy('whether it is hot')).toBe('whether it is hot');
  });
  it('knows when nothing that was found speaks of the subject', () => {
    expect(unanswered('how high above the sea is this place', ['Nearest mapped hospital: X'])).toBe(true);
    expect(unanswered('nearest hospital', ['Nearest mapped hospital: X'])).toBe(false);
  });
});
