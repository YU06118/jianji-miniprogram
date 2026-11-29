
import type { CompatInfo } from '../../types';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';

interface PrivacyData {
  compat: CompatInfo | null;
  navSafeTop: number;
  pageEnterSeq: 0 | 1 | 2;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    pageEnterSeq: 0,
  } as PrivacyData,

  onLoad(): void {
    this.setData(getThemeBootstrap());
    playPageEnter(this); 
  },
});
