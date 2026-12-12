import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (
        (specifier.startsWith('./') || specifier.startsWith('../')) &&
        specifier.endsWith('.js') &&
        context.parentURL?.startsWith('file:')
      ) {
        const tsSpecifier = `${specifier.slice(0, -3)}.ts`;
        const candidateUrl = new URL(tsSpecifier, context.parentURL);
        if (existsSync(fileURLToPath(candidateUrl))) {
          return nextResolve(tsSpecifier, context);
        }
      }
      throw err;
    }
  }
});
