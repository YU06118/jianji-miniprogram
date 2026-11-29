
import type { CompatInfo } from '../../types';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';

interface AboutData {
  compat: CompatInfo | null;
  navSafeTop: number;
  pageEnterSeq: 0 | 1 | 2;
  version: string;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    version: '1.0.0',
  } as AboutData,

  onLoad(): void {
    this.setData(getThemeBootstrap());
    playPageEnter(this); 
  },
});
