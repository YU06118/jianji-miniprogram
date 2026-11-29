Component({
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    handle: { type: Boolean, value: true },
    mode: { type: String, value: '' },
  },
  data: {
    visible: false,
    animating: false,
  },
  observers: {
    show(value: boolean): void {
      if (value) {
        this.setData({ visible: true });
        wx.nextTick(() => this.setData({ animating: true }));
      } else if (this.data.visible) {
        this.setData({ animating: false });
        setTimeout(() => {
          if (!this.data.animating) {
            this.setData({ visible: false });
            this.triggerEvent('closed');
          }
        }, 320);
      }
    },
  },
  methods: {
    onMaskTap(): void {
      this.triggerEvent('close');
    },
    onSheetTap(): void {
    },
    onExit(): void {
      this.triggerEvent('close');
    },
  },
});
