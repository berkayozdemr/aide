// Before anything is drawn: picks what is for the visitor's own computer, Mac or Windows. Without this script, the page shows both.
{
  const { userAgentData, platform, maxTouchPoints } = navigator;
  const name = userAgentData?.platform || platform;
  const isWindows = /^win/i.test(name);
  // An iPad says that it's a Mac.
  const isMac = /^mac/i.test(name) && maxTouchPoints < 2;
  document.documentElement.dataset.system = isWindows ? 'windows' : 'mac';
  if (!isWindows && !isMac) document.documentElement.dataset.elsewhere = '';
}
