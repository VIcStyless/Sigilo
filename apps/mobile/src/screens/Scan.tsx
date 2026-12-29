import type { ReactNode } from 'react';
import { back } from '../lib/store.ts';
import { Page } from '../ui/kit.tsx';
export function Scan(): ReactNode { return <Page over title="" onBack={back}>{null}</Page>; }
