import cinderSpider from '../../../assets/characters/cinder-spider.json';
import groveGuardian from '../../../assets/characters/grove-guardian.json';
import griefKing from '../../../assets/characters/grief-king.json';
import eclipseLord from '../../../assets/characters/eclipse-lord.json';
import rimeSentry from '../../../assets/characters/rime-sentry.json';
import knight from '../../../assets/characters/knight.json';
import model0 from '../../../assets/characters/abyss-wisp.json';
import model1 from '../../../assets/characters/ash-stalker.json';
import model2 from '../../../assets/characters/bone-tyrant.json';
import model3 from '../../../assets/characters/chaos-construct.json';
import model4 from '../../../assets/characters/crypt-channeler.json';
import model5 from '../../../assets/characters/druid-bear.json';
import model6 from '../../../assets/characters/druid-wolf.json';
import model7 from '../../../assets/characters/druid.json';
import model8 from '../../../assets/characters/ember-widow.json';
import model9 from '../../../assets/characters/frost-warden.json';
import model10 from '../../../assets/characters/ranger.json';
import model11 from '../../../assets/characters/witch.json';

export const CHARACTER_RECIPES: Readonly<Record<string, unknown>> = {
  'abyss-wisp': model0,
  'ash-stalker': model1,
  'bone-tyrant': model2,
  'chaos-construct': model3,
  'crypt-channeler': model4,
  'druid-bear': model5,
  'druid-wolf': model6,
  druid: model7,
  'ember-widow': model8,
  'frost-warden': model9,
  ranger: model10,
  witch: model11,
  'rime-sentry': rimeSentry,
  'grove-guardian': groveGuardian,
  'cinder-spider': cinderSpider,
  'eclipse-lord': eclipseLord,
  'grief-king': griefKing,
  knight,
};
