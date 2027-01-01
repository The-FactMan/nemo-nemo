(() => {
  const install = document.getElementById('install-app');
  const guide = document.getElementById('install-guide');
  const status = document.getElementById('offline-status');
  let pending;

  function installed() {
    pending = null;
    install.hidden = true;
    guide.textContent = '앱으로 설치했어요. 홈 화면이나 앱 목록에서 열 수 있어요.';
  }
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) installed();
  window.addEventListener('appinstalled', installed);
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    pending = event;
    install.hidden = false;
    guide.textContent = '설치하면 앱 목록에서 바로 열 수 있어요.';
  });
  install.onclick = async () => {
    const prompt = pending;
    pending = null;
    install.hidden = true;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'dismissed') guide.textContent = '설치를 취소했어요. 브라우저 메뉴에서 다시 설치할 수 있어요.';
    } catch {
      guide.textContent = '설치 창을 열 수 없어요. 브라우저 메뉴에서 설치를 확인하세요.';
    }
  };

  if (location.protocol === 'file:' || !isSecureContext) {
    guide.textContent = '설치하려면 HTTPS로 공개된 게임을 열어 주세요.';
    status.textContent = '이 주소에서는 오프라인 저장을 지원하지 않아요.';
    return;
  }
  if (!('serviceWorker' in navigator)) {
    status.textContent = '이 브라우저는 오프라인 저장을 지원하지 않아요.';
    return;
  }
  navigator.serviceWorker.register('./sw.js').then(registration => {
    let checking = false;
    function updateStatus() {
      if (registration.waiting) {
        status.textContent = '새 버전이 준비됐어요. 게임 창을 모두 닫고 다시 열어 주세요.';
      } else if (!checking && !registration.installing && registration.active?.state === 'activated') {
        checking = true;
        const channel = new MessageChannel();
        function finish(ready) {
          clearTimeout(timeout);
          channel.port1.close();
          checking = false;
          if (registration.waiting || registration.installing) return;
          status.textContent = ready
            ? '오프라인 준비 완료 · 인터넷 없이도 이 주소에서 플레이할 수 있어요.'
            : '오프라인 파일을 확인하지 못했어요. 인터넷 연결 후 새로고침해 주세요.';
        }
        const timeout = setTimeout(() => finish(false), 10000);
        channel.port1.onmessage = event => finish(event.data === true);
        registration.active.postMessage('check-offline', [channel.port2]);
      }
    }
    function watchInstall() {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'redundant') {
          status.textContent = '새 게임 파일을 저장하지 못했어요. 연결과 저장 공간을 확인한 뒤 다시 열어 주세요.';
        } else updateStatus();
      });
    }
    watchInstall();
    registration.addEventListener('updatefound', watchInstall);
    navigator.serviceWorker.ready.then(updateStatus);
    updateStatus();
  }).catch(() => {
    status.textContent = '오프라인 준비에 실패했어요. 연결과 브라우저 권한을 확인한 뒤 새로고침해 주세요.';
  });
})();
