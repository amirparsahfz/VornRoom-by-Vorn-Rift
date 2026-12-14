import React, { useState } from 'react';
import {
  ArrowLeft, ArrowRight, ArrowUpLeft, ArrowUpRight, AudioLines, Check, ChevronDown,
  ClipboardCheck, MonitorPlay, PencilRuler, Play, Radio, Video, Users, Ticket, MessagesSquare,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { Modal } from '../ui/Overlay.tsx';
import { ClassPreview } from './ClassPreview.tsx';

export const HomePage: React.FC<{ onOpenAuth: () => void }> = ({ onOpenAuth }) => {
  const { locale, navigate, firebaseUser, isGuest } = useApp();
  const [demo, setDemo] = useState(false);
  const [selected, setSelected] = useState(0);
  const fa = locale === 'fa';
  const say = (persian: string, english: string) => fa ? persian : english;
  const signedIn = Boolean(firebaseUser && !isGuest);
  const Arrow = fa ? ArrowLeft : ArrowRight;
  const Open = fa ? ArrowUpLeft : ArrowUpRight;
  const start = () => {
    setDemo(false);
    if (signedIn) navigate('/dashboard');
    else onOpenAuth();
  };
  const startLabel = signedIn ? say('ورود به داشبورد', 'Open dashboard') : say('شروع رایگان', 'Start for free');
  const tools = [
    [Video, say('کلاس آنلاین', 'Live classes'), say('صدا و تصویر هم‌زمان', 'Real-time video and audio'), '/classes'],
    [PencilRuler, say('تخته سفید تعاملی', 'Shared whiteboard'), say('نوشتن و طراحی گروهی', 'Draw and write together'), '/classes?step=whiteboard'],
    [Radio, say('وبینار و رویداد', 'Webinars & events'), say('ثبت‌نام و فروش بلیط', 'Registration and tickets'), '/webinars'],
    [ClipboardCheck, say('حضور و غیاب', 'Attendance'), say('گزارش خودکار جلسات', 'Automatic session reports'), '/classes?step=attendance'],
  ] as const;
  const spaces = [
    {
      icon: MonitorPlay, name: say('کلاس', 'Classes'), photo: 'usecase_online_class-800',
      title: say('روی یک صفحه درس بدهید', 'Teach on the same page'),
      body: say('جزوه را باز کنید، روی PDF بنویسید و قلم را به یکی از شاگردها بدهید تا راه‌حلش را نشان دهد.', 'Open a PDF, mark up the lesson and give a student the pen to show how they solved it.'),
      action: say('آشنایی با کلاس', 'Explore classes'), path: '/classes',
    },
    {
      icon: Ticket, name: say('وبینار', 'Webinars'), photo: 'usecase_webinar_stage-800',
      title: say('از اولین بلیط تا شروع پخش', 'From ticket to broadcast'),
      body: say('برای رویدادتان بلیط رایگان یا پولی تعریف کنید، کد تخفیف بسازید و با یک لینک ثبت‌نام بگیرید.', 'Set free or paid ticket tiers, create a promo code and share a registration link with your audience.'),
      action: say('دیدن وبینارها', 'Browse webinars'), path: '/webinars',
    },
    {
      icon: Users, name: say('آموزشگاه', 'Institutes'), photo: 'about_team_studio-960',
      title: say('یک فضای مستقل برای تیم شما', 'A space for your whole team'),
      body: say('برای مدرس‌ها نقش تعیین کنید، جلسات را مدیریت کنید و گزارش حضور هر کلاس را به صورت اکسل بگیرید.', 'Assign roles to teachers, organize sessions and export an attendance spreadsheet for each class.'),
      action: say('مقایسه پلن‌ها', 'Compare plans'), path: '/pricing',
    },
  ];
  const current = spaces[selected];
  const answers = [
    [say('برای ورود به کلاس چه چیزی نصب کنم؟', 'Do I need to install an app?'), say('لینک جلسه را در مرورگر موبایل یا کامپیوتر باز کنید. اگر می‌خواهید صحبت کنید یا تصویرتان را به اشتراک بگذارید، دسترسی میکروفون یا دوربین را بدهید.', 'Open the session link in your phone or desktop browser. Allow microphone or camera access when you want to speak or share video.')],
    [say('می‌توانم هنگام تدریس روی PDF بنویسم؟', 'Can I annotate a PDF while teaching?'), say('بله. با قلم و هایلایتر روی هر صفحه یادداشت بگذارید. دانشجوها می‌توانند همراه شما پیش بروند یا صفحه‌ها را مستقل مرور کنند.', 'Yes. Draw or highlight on each page. Students can follow the presenter or browse the document independently.')],
    [say('ضبط جلسه در اختیار چه کسی است؟', 'Who controls recording?'), say('میزبان ضبط را شروع می‌کند و شرکت‌کنندگان نشان ضبط را در کلاس می‌بینند.', 'The host starts recording. Everyone in the room sees the recording indicator.')],
  ];
  return (
    <>
      <section className="horizon">
        <div className="vr-container horizon-grid">
          <div className="horizon-copy">
            <div className="horizon-kicker"><AudioLines size={18}/>{say('پلتفرم آموزش زنده', 'Live learning platform')}</div>
            <h1>{say('کلاس آنلاین،', 'Live classes,')}<br/><span>{say('فراتر از فاصله‌ها', 'closer than ever')}</span></h1>
            <p>{say('با وُرن‌روم کلاس و وبینار برگزار کنید، روی تخته مشترک بنویسید و از هر جایی کنار هم یاد بگیرید.', 'Host a class or webinar, sketch on a shared whiteboard and learn together from anywhere with VornRoom.')}</p>
            <div className="horizon-actions">
              <button className="sunrise" onClick={start}>{startLabel}<Arrow size={20}/></button>
              <button className="tour" onClick={() => setDemo(true)}><Play size={16} fill="currentColor"/>{say('دموی کلاس', 'Try the demo')}</button>
            </div>
            <div className="horizon-notes"><span><Check/>{say('بدون نیاز به نصب', 'No installation')}</span><span><Check/>{say('موبایل و دسکتاپ', 'Mobile and desktop')}</span></div>
          </div>
          <ClassPreview fa={fa} expand={() => setDemo(true)}/>
        </div>
      </section>
      <div className="vr-container">
        <nav className="tool-line" aria-label={say('ابزارهای آموزش', 'Teaching tools')}>
          {tools.map(([Icon,title,body,path]) => (
            <button key={title} onClick={() => navigate(path)}>
              <span><Icon/></span><div><strong>{title}</strong><small>{body}</small></div>
            </button>
          ))}
        </nav>
        <section className="spaces">
          <h2>{say('فضای آموزش خودتان را بسازید', 'Make the room yours')}</h2>
          <div className="space-switch">
            {spaces.map(({name,icon: Icon},index) => (
              <button key={name} aria-pressed={index === selected} onClick={() => setSelected(index)}><Icon size={17}/>{name}</button>
            ))}
          </div>
          <div key={current.path} className="space-detail vr-animate-fade">
            <img src={'/assets/images/' + current.photo + '.webp'} alt="" loading="lazy" width="800" height="546"/>
            <div aria-live="polite">
              <current.icon size={34} />
              <h3>{current.title}</h3>
              <p>{current.body}</p>
              <button onClick={() => navigate(current.path)}>{current.action}<Open size={18}/></button>
            </div>
          </div>
        </section>
        <section className="common-questions">
          <div>
            <h2>{say('پرسش‌های رایج', 'Common questions')}</h2>
            <button onClick={() => navigate('/help')}><MessagesSquare size={17}/>{say('مرکز راهنما', 'Visit the help center')}</button>
          </div>
          <div>{answers.map(([question,answer]) => (
            <details key={question}><summary>{question}<ChevronDown size={19}/></summary><p>{answer}</p></details>
          ))}</div>
        </section>
        <section className="last-call">
          <h2>{say('اولین کلاس را شروع کنید', 'Start your first class')}</h2>
          <button className="sunrise" onClick={start}>{startLabel}<Arrow size={18}/></button>
        </section>
      </div>
      <Modal open={demo} onClose={() => setDemo(false)} size="lg" title={say('دموی تعاملی کلاس', 'Interactive classroom demo')}
        closeLabel={say('بستن', 'Close')} description={say('روی تصویر هر نفر بزنید یا ابزارها را امتحان کنید. این دمو به دوربین و میکروفون شما دسترسی ندارد.', 'Select a speaker or try the controls. This preview never accesses your camera or microphone.')}>
        <div className="demo-room"><ClassPreview fa={fa}/></div>
      </Modal>
    </>
  );
};
