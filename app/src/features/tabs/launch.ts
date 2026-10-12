// Where this launch of the app started, read once by the root layout. The tabs layout sends
// a plain launch ("/") to Home; a launch on a link (a friend's page, /friends) stays put, and
// so does everything after, like "See Ana's map" from a friend's page.
import { createContext } from 'react';

export const LaunchPath = createContext<string | null>(null);
