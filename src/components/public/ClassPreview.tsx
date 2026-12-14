import React, { useState } from 'react';
import { AudioLines, Hand, Maximize2, Mic, MicOff, Presentation, Video, VideoOff } from 'lucide-react';

const people = [
  ['سارا احمدی', 'Sara Ahmadi'],
  ['آرمان', 'Arman'],
  ['نیلوفر', 'Niloufar'],
  ['رضا', 'Reza'],
];

function Portrait({ id }: { id: number }) {
  return <img src="/assets/images/classroom.webp" data-person={id} alt="" fetchPriority="high" />;
}

export function ClassPreview({ fa, expand }: { fa: boolean; expand?: () => void }) {
  const [speaker, setSpeaker] = useState(0);
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(true);
  const [hand, setHand] = useState(false);
  const [board, setBoard] = useState(false);
  const label = (id: number) => people[id][fa ? 0 : 1];
  const actions = [
    { icon: mic ? Mic : MicOff, name: fa ? 'میکروفون' : 'Microphone', active: mic, toggle: setMic },
    { icon: camera ? Video : VideoOff, name: fa ? 'دوربین' : 'Camera', active: camera, toggle: setCamera },
    { icon: Presentation, name: fa ? 'ارائه' : 'Presentation', active: board, toggle: setBoard },
    { icon: Hand, name: fa ? 'بالا بردن دست' : 'Raise hand', active: hand, toggle: setHand },
  ];
  return (
    <div className="class-preview" dir="ltr" role="group" aria-label={fa ? 'پیش‌نمایش تعاملی کلاس' : 'Interactive classroom preview'}>
      <div className="demo-window">
        <div className="demo-stage">
          {board ? (
            <div className="demo-slide">
              <svg viewBox="0 0 260 100" aria-hidden="true">
                <circle cx="65" cy="50" r="44" fill="#ff9c90"/>
                <rect x="88" y="6" width="88" height="88" rx="20" fill="#9774ff"/>
                <path d="M195 4 247 94H143Z" fill="#4ccad9" />
              </svg>
              {fa ? 'مبانی طراحی' : 'Design foundations'}
            </div>
          ) : camera ? <Portrait key={speaker} id={speaker}/> : <span className="camera-off"><VideoOff size={38}/></span>}
          <span className="demo-live"><i/>{fa ? 'زنده' : 'LIVE'}</span>
          <span className="demo-name" dir={fa ? 'rtl' : 'ltr'} aria-live="polite">
            {mic ? <AudioLines/> : <MicOff/>}{label(speaker)}{speaker === 0 && (fa ? ' · مدرس' : ' · Teacher')}
          </span>
          {hand && <span className="demo-hand"><Hand size={17}/>{fa ? 'دست شما بالاست' : 'Hand raised'}</span>}
        </div>
        <div className="demo-strip">
          {people.map((_, id) => id !== speaker && (
            <button key={id} type="button" onClick={() => {setSpeaker(id); setCamera(true); setBoard(false);}}
              aria-label={(fa ? 'نمایش ' : 'Show ') + label(id)} title={label(id)}>
              <Portrait id={id}/><MicOff aria-hidden="true"/>
            </button>
          ))}
        </div>
      </div>
      <div className="demo-dock">
        {actions.map(({icon: Icon, name, active, toggle}) => (
          <button type="button" key={name} aria-pressed={active} title={name} aria-label={name}
            onClick={() => toggle(!active)}><Icon /></button>
        ))}
        {expand && <button type="button" aria-label={fa ? 'بزرگ‌نمایی' : 'Expand preview'} onClick={expand}><Maximize2/></button>}
      </div>
    </div>
  );
}
