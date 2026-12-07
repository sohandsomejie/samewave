import { computed, onBeforeUnmount, ref } from 'vue';
import { loadNickname, saveNickname } from '../profile/nicknameStorage';
import type { PreviewScenario, RoomMember, SharingState } from './types';

/** 只驱动交互预览，不采集设备、不连接网络，也不代表真实成员状态。 */
export function useRoomPrototype() {
  const savedNickname = ref(loadNickname());
  const scenario = ref<PreviewScenario>('friends');
  const phase = ref<'idle' | 'joining' | 'joined'>('idle');
  const nickname = ref(savedNickname.value);
  const muted = ref(false);
  const sharing = ref<SharingState>('none');
  const shareSource = ref('整个屏幕');
  const watching = ref(false);
  const connectionIssue = ref(false);
  const retrying = ref(false);
  const toast = ref('');
  let actionTimer: ReturnType<typeof setTimeout> | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  const members = computed<RoomMember[]>(() => {
    const friends: RoomMember[] =
      scenario.value === 'empty'
        ? []
        : [
            {
              id: 'demo-bei',
              name: '小北',
              initial: '北',
              color: 'peach',
              status: connectionIssue.value ? '等待连接恢复' : '正在说话',
              muted: false,
              speaking: !connectionIssue.value,
            },
            {
              id: 'demo-luna',
              name: 'Luna',
              initial: 'L',
              color: 'violet',
              status:
                sharing.value === 'friend' ? '正在共享屏幕' : '在线，等你开黑',
              muted: false,
              speaking: false,
              sharing: sharing.value === 'friend',
            },
            {
              id: 'demo-che',
              name: '阿澈',
              initial: '澈',
              color: 'mint',
              status: '麦克风已关闭',
              muted: true,
              speaking: false,
            },
          ];
    if (phase.value === 'joined')
      friends.push({
        id: 'self',
        name: nickname.value || '你',
        initial: (nickname.value || '你').slice(0, 1),
        color: 'self',
        status: connectionIssue.value
          ? '等待重新连接'
          : sharing.value === 'self'
            ? '正在共享屏幕'
            : muted.value
              ? '麦克风已关闭'
              : '在线，一起玩',
        muted: muted.value,
        speaking: false,
        isSelf: true,
        sharing: sharing.value === 'self',
      });
    return friends;
  });
  function notify(message: string) {
    clearTimeout(toastTimer);
    toast.value = message;
    toastTimer = setTimeout(() => {
      toast.value = '';
    }, 3000);
  }
  function join(name: string, initiallyMuted: boolean) {
    if (phase.value !== 'idle' || !name.trim()) return;
    nickname.value = name.trim();
    savedNickname.value = nickname.value;
    muted.value = initiallyMuted;
    saveNickname(nickname.value);
    phase.value = 'joining';
    clearTimeout(actionTimer);
    actionTimer = setTimeout(() => {
      phase.value = 'joined';
      notify('你已加入房间。朋友们，都在这儿。');
    }, 650);
  }
  function startSharing(source: 'screen' | 'window') {
    if (
      phase.value !== 'joined' ||
      connectionIssue.value ||
      sharing.value === 'friend'
    )
      return;
    sharing.value = 'self';
    shareSource.value = source === 'screen' ? '整个屏幕' : '一个窗口';
    watching.value = false;
    notify('共享预览已开启。');
  }
  function stopSharing() {
    sharing.value = 'none';
    notify('屏幕共享已结束，语音还在。');
  }
  function leave() {
    clearTimeout(actionTimer);
    if (sharing.value === 'self') sharing.value = 'none';
    phase.value = 'idle';
    watching.value = false;
    connectionIssue.value = false;
    retrying.value = false;
    notify('已离开语音，随时回来。');
  }
  function retry() {
    if (retrying.value) return;
    retrying.value = true;
    clearTimeout(actionTimer);
    actionTimer = setTimeout(() => {
      retrying.value = false;
      connectionIssue.value = false;
      notify('重新连上了，继续聊吧。');
    }, 900);
  }
  function applyScenario(next: PreviewScenario) {
    clearTimeout(actionTimer);
    clearTimeout(toastTimer);
    toast.value = '';
    scenario.value = next;
    phase.value = next === 'reconnecting' ? 'joined' : 'idle';
    nickname.value ||= '你';
    sharing.value = next === 'sharing' ? 'friend' : 'none';
    watching.value = false;
    muted.value = false;
    connectionIssue.value = next === 'reconnecting';
    retrying.value = false;
  }
  onBeforeUnmount(() => {
    clearTimeout(actionTimer);
    clearTimeout(toastTimer);
  });
  return {
    scenario,
    phase,
    nickname,
    savedNickname,
    muted,
    sharing,
    shareSource,
    watching,
    connectionIssue,
    retrying,
    toast,
    members,
    notify,
    join,
    startSharing,
    stopSharing,
    leave,
    retry,
    applyScenario,
  };
}
