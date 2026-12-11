import { IMAGE_DIR_NAME, persistImage } from '../image';

const USER_DATA_PATH = 'wxfile://usr';
const DIR = `${USER_DATA_PATH}/${IMAGE_DIR_NAME}`;

interface FakeFs {
  files: Map<string, string>;
  copyCalls: string[];
  failCopy: boolean;
}

interface AccessOption {
  path: string;
  success: () => void;
  fail: (err: { errMsg: string }) => void;
}

interface MkdirOption {
  dirPath: string;
  recursive?: boolean;
  success: () => void;
  fail: (err: { errMsg: string }) => void;
}

interface CopyFileOption {
  srcPath: string;
  destPath: string;
  success: () => void;
  fail: (err: { errMsg: string }) => void;
}

function installWx(state: FakeFs): void {
  const wxMock = {
    env: { USER_DATA_PATH },
    showToast: jest.fn(),
    showModal: jest.fn(),
    getFileSystemManager: () => ({
      access: (option: AccessOption) => {
        if (state.files.has(option.path)) option.success();
        else option.fail({ errMsg: 'access:fail no such file or directory' });
      },
      mkdir: (option: MkdirOption) => option.success(),
      copyFile: (option: CopyFileOption) => {
        state.copyCalls.push(option.destPath);
        if (state.failCopy) {
          option.fail({
            errMsg: 'copyFile:fail the maximum size of the file storage limit is exceeded',
          });
          return;
        }
        const payload = state.files.get(option.srcPath);
        if (payload === undefined) {
          option.fail({ errMsg: 'copyFile:fail no such file or directory' });
          return;
        }
        state.files.set(option.destPath, payload);
        option.success();
      },
    }),
  };
  (globalThis as unknown as { wx: unknown }).wx = wxMock;
}

function makeState(): FakeFs {
  return { files: new Map<string, string>(), copyCalls: [], failCopy: false };
}

describe('image.persistImage（P1-7 凭证落盘）', () => {
  let state: FakeFs;

  beforeEach(() => {
    state = makeState();
    state.files.set('wxfile://tmp_abc.jpg', 'JPEG');
    installWx(state);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete (globalThis as unknown as { wx?: unknown }).wx;
  });

  it('临时路径复制到 USER_DATA_PATH 固定子目录并返回持久路径', async () => {
    const saved = await persistImage('wxfile://tmp_abc.jpg');
    expect(saved.startsWith(`${DIR}/`)).toBe(true);
    expect(saved.endsWith('.jpg')).toBe(true);
    expect(state.files.get(saved)).toBe('JPEG');
    expect(state.files.has('wxfile://tmp_abc.jpg')).toBe(true);
  });

  it('幂等：已是持久路径时原样返回，不再复制', async () => {
    const saved = await persistImage('wxfile://tmp_abc.jpg');
    const again = await persistImage(saved);
    expect(again).toBe(saved);
    expect(state.copyCalls).toHaveLength(1);
  });

  it('重名时换一个文件名，不覆盖已有文件', async () => {
    const fixedNow = 1700000000000;
    jest.spyOn(Date, 'now').mockReturnValue(fixedNow);
    const random = jest.spyOn(Math, 'random');
    random.mockReturnValueOnce(0.1).mockReturnValueOnce(0.2);
    const taken = `${DIR}/img-${fixedNow.toString(36)}-${Math.floor(0.1 * 0x10000).toString(36)}.jpg`;
    state.files.set(taken, 'OLD');

    const saved = await persistImage('wxfile://tmp_abc.jpg');

    expect(saved).not.toBe(taken);
    expect(state.files.get(taken)).toBe('OLD');
    expect(state.files.get(saved)).toBe('JPEG');
  });

  it('保留原扩展名，无扩展名时补 .jpg', async () => {
    state.files.set('wxfile://tmp_abc.png', 'PNG');
    state.files.set('wxfile://tmp_noext', 'RAW');
    expect((await persistImage('wxfile://tmp_abc.png')).endsWith('.png')).toBe(true);
    expect((await persistImage('wxfile://tmp_noext')).endsWith('.jpg')).toBe(true);
  });

  it('配额满等写入失败时降级返回临时路径并上报，不抛给调用方', async () => {
    state.failCopy = true;
    await expect(persistImage('wxfile://tmp_abc.jpg')).resolves.toBe('wxfile://tmp_abc.jpg');
    expect(console.error).toHaveBeenCalled();
  });

  it('wx.env 不可用时同样降级返回原路径', async () => {
    (globalThis as unknown as { wx: unknown }).wx = { showToast: jest.fn(), showModal: jest.fn() };
    await expect(persistImage('wxfile://tmp_abc.jpg')).resolves.toBe('wxfile://tmp_abc.jpg');
  });
});
