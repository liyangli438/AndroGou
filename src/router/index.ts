import { createRouter, createWebHashHistory } from 'vue-router';
import HomeView from '@/views/HomeView.vue';
import ExploreView from '@/views/ExploreView.vue';
import LibraryView from '@/views/LibraryView.vue';
import SettingsView from '@/views/SettingsView.vue';
import PersonalFmView from '@/views/PersonalFmView.vue';

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/fm', name: 'fm', component: PersonalFmView },
    { path: '/explore', name: 'explore', component: ExploreView },
    { path: '/library', name: 'library', component: LibraryView },
    { path: '/settings', name: 'settings', component: SettingsView },
  ],
});
