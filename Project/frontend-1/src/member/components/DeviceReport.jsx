// Tells the API once per visit what kind of device the member uses (phone, tablet, laptop or desktop), so surveys that need
// one can be matched. Two hints only: whether the screen takes touch, and whether the device runs on a battery that is in
// use. The system comes from the request itself; nothing else is read or sent.
import { useEffect } from 'react';
import { useMe } from '../data/MemberData.jsx';
import { actions } from '../data/source.js';

const KEY = 't2o.device';

async function onBattery() {
  try {
    const b = await navigator.getBattery?.();
    return Boolean(b) && (!b.charging || b.level < 1);
  } catch { return false; }
}

export default function DeviceReport() {
  const member = useMe();
  const id = member?._id || member?.id || null;
  useEffect(() => {
    if (!id) return;
    try {
      if (sessionStorage.getItem(KEY) === String(id)) return;
      sessionStorage.setItem(KEY, String(id));
    } catch { /* storage blocked: it is sent again on the next page load */ }
    onBattery()
      .then((battery) => actions.reportDevice({ touch: navigator.maxTouchPoints || 0, battery }))
      .catch(() => {}); // never worth an error on screen
  }, [id]);
  return null;
}
