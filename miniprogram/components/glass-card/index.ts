Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  properties: {
    padded: { type: Boolean, value: true },
    interactive: { type: Boolean, value: false },
    extClass: { type: String, value: '' },
  },
  methods: {
    onTap(): void {
      if (this.properties.interactive) {
        this.triggerEvent('tapcard');
      }
    },
  },
});
