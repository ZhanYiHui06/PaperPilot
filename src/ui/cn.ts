import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// tailwind-merge needs to know our custom scales so it de-duplicates them
// correctly (e.g. `text-caption` is a font size, not a colour).
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['caption', 'body', 'body-lg', 'title', 'heading', 'display'],
      radius: ['xs', 'sm', 'md', 'lg', 'full'],
      shadow: ['xs', 'sm', 'md', 'lg'],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
