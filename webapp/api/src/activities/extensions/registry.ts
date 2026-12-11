import { ActivityDefinition } from '../definitions/activity-definition';
import { ActivityExtension } from './activity-extension';
import { debordementExtension } from './debordement.extension';
import { b2bExtension } from './b2b.extension';

// A new source of extra figures goes here; a definition opts in by listing its key in `extensions`.
const EXTENSIONS: ActivityExtension[] = [debordementExtension, b2bExtension];

const byKey = new Map(EXTENSIONS.map((e) => [e.key, e]));

/** The extensions a definition declares, in its order; an unknown key is a programming error. */
export function extensionsFor(definition: Pick<ActivityDefinition, 'extensions'>): ActivityExtension[] {
  return (definition.extensions ?? []).map((key) => {
    const extension = byKey.get(key);
    if (!extension) throw new Error(`Unknown activity extension "${key}"`);
    return extension;
  });
}
