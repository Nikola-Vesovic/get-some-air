import { Routes } from '@angular/router';
import { GamePage } from './screens/game-page';

export const routes: Routes = [
  { path: '', component: GamePage, title: 'Ground to Air — JetBrains Air Squadron Command' },
  {
    path: 'tv',
    loadComponent: () => import('./tv/tv-page').then((m) => m.TvPage),
    title: 'Ground to Air — Live Booth',
  },
  { path: '**', redirectTo: '' },
];
