import { NotFoundException } from '@nestjs/common';
import { ActivityDefinition } from './activity-definition';
import { telco } from './telco';
import { energy } from './energy';
import { inboundEnergy } from './inbound-energy';
import { b2b } from './b2b';

// A new way of calculating a point prod goes here; admins then pick it when creating an activity.
const DEFINITIONS: ActivityDefinition[] = [telco, energy, inboundEnergy, b2b];

const bySlug = new Map(DEFINITIONS.map((d) => [d.slug, d]));

export function definitionFor(key: string): ActivityDefinition {
  const definition = bySlug.get(key);
  if (!definition) throw new NotFoundException(`No point prod definition "${key}"`);
  return definition;
}

export const definitionChoices = () => DEFINITIONS.map((d) => ({ key: d.slug, label: d.label }));
