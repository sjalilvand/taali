import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource-variable/vazirmatn';
import './style.css';

const fa = new Intl.NumberFormat('fa-IR', {maximumFractionDigits: 1});
const formatDate = new Intl.DateTimeFormat('fa-IR', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran'});
const percent = value => fa.format(value) + '٪';
const evidenceStatus = {pending: 'در انتظار بررسی', approved: 'تأیید شده', rejected: 'رد شده'};

async function api(path, method = 'GET', body) {
  const json = body && !(body instanceof FormData);
  const response = await fetch('/api' + path, {
    method,
    headers: json ? {'Content-Type': 'application/json'} : {},
    body: json ? JSON.stringify(body) : body,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const message = typeof data.detail === 'string' ? data.detail : ({
      413: 'حجم فایل بیش از حد مجاز است.',
      422: 'مقادیر فرم را بررسی کنید.',
    }[response.status] || 'ارتباط با سامانه برقرار نشد.');
    throw Object.assign(new Error(message), {status: response.status});
  }
  return response.json();
}

function Meter({value}) {
  return <div className="meter"><progress value={value} max="100" aria-label="پیشرفت مستند"/><b>{percent(value)}</b></div>;
}

function Field({label, children}) {
  return <label className="field">{label}{children}</label>;
}

function Form({children, label = 'ذخیره', onSubmit}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setError('');
    setBusy(true);
    try {
      await onSubmit(new FormData(form));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return <form onSubmit={submit}>
    <fieldset disabled={busy}>{children}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" type="submit">{busy ? 'در حال ثبت…' : label}</button>
    </fieldset>
  </form>;
}

function Dialog({title, onClose, children}) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog ref={dialog} onCancel={onClose}>
    <div className="section-head"><h2>{title}</h2><button className="ghost" onClick={onClose} aria-label="بستن">×</button></div>
    {children}
  </dialog>;
}

function Trend({history}) {
  const canvas = useRef(null);
  const points = history.slice(-20);
  useEffect(() => {
    const context = canvas.current.getContext('2d');
    const {width, height} = canvas.current;
    const inset = 28;
    const chartHeight = height - inset * 2;
    const chartWidth = width - inset * 2;
    context.clearRect(0, 0, width, height);
    context.strokeStyle = '#dce7ec';
    for (const mark of [0, 25, 50, 75, 100]) {
      const y = height - inset - mark * chartHeight / 100;
      context.beginPath();
      context.moveTo(inset, y);
      context.lineTo(width - inset, y);
      context.stroke();
    }
    const coords = points.map((point, index) => [
      inset + index * chartWidth / Math.max(points.length - 1, 1),
      height - inset - point.progress * chartHeight / 100,
    ]);
    context.beginPath();
    for (const [index, [x, y]] of coords.entries()) {
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = '#00796c';
    context.lineWidth = 3;
    context.stroke();
    context.fillStyle = '#00796c';
    for (const [x, y] of coords) {
      context.beginPath();
      context.arc(x, y, 4, 0, Math.PI * 2);
      context.fill();
    }
  }, [history]);
  return <section className="card">
    <h2>روند پیشرفت مستند</h2>
    <div className="chart" dir="ltr"><div className="scale"><span>۱۰۰٪</span><span>۵۰٪</span><span>۰٪</span></div>
      <canvas ref={canvas} width="620" height="185" role="img" aria-label="نمودار بیست ثبت اخیر پیشرفت"/>
    </div>
    <details className="history"><summary>سوابق پیشرفت</summary>
      <table><thead><tr><th>زمان ثبت</th><th>پیشرفت</th></tr></thead>
        <tbody>{[...history].reverse().map((point, index) => <tr key={index}><td>{formatDate.format(new Date(point.at))}</td><td>{percent(point.progress)}</td></tr>)}</tbody>
      </table>
    </details>
  </section>;
}

function Dashboard({data, onOpen, onCreate}) {
  const [criterion, setCriterion] = useState('');
  const [search, setSearch] = useState('');
  const [indicatorSearch, setIndicatorSearch] = useState('');
  const indicators = data.indicators.filter(item => (!criterion || item.criterion === Number(criterion)) &&
    (item.code.toLowerCase() + ' ' + item.title).includes(indicatorSearch.trim().toLowerCase()));
  const projects = data.projects.filter(project => (!criterion || project.criterion === Number(criterion)) &&
    (project.title + ' ' + project.owner).includes(search.trim()));
  const taskCount = data.projects.reduce((sum, project) => sum + project.task_count, 0);
  const completed = data.projects.reduce((sum, project) => sum + project.completed, 0);
  const late = data.projects.reduce((sum, project) => sum + project.overdue, 0);
  const criterionProgress = data.criteria.map(item => {
    const items = data.projects.filter(project => project.criterion === item.id && project.task_count);
    return {...item, count: items.length, progress: items.length ? items.reduce((sum, project) => sum + project.progress, 0) / items.length : 0};
  });
  const tracked = data.projects.filter(project => project.task_count);
  const average = tracked.length ? tracked.reduce((sum, project) => sum + project.progress, 0) / tracked.length : 0;
  return <>
    <div className="hero"><div><p className="eyebrow">مدیریت تعالی سازمانی</p><h1>داشبورد کنترل پروژه</h1>
      <p>پایش پروژه‌های بهبود و پیشرفت به تفکیک معیارهای ارزیابی</p></div>
      <button className="primary" onClick={onCreate}>＋ پروژه جدید</button>
    </div>
    <div className="stats">
      {[
        ['پیشرفت مستند سبد', percent(average), 'میانگین پروژه‌های دارای فعالیت', 'blue'],
        ['فعالیت‌های تکمیل‌شده', fa.format(completed), 'از ' + fa.format(taskCount) + ' فعالیت ثبت‌شده', 'green'],
        ['فعالیت‌های عقب‌افتاده', fa.format(late), 'دارای مهلت گذشته و تکمیل‌نشده', 'rose'],
        ['مستندات در انتظار بررسی', fa.format(data.pending), 'در صف تصمیم‌گیری', 'violet'],
      ].map(([label, value, detail, color]) => <div className={'card stat ' + color} key={label}><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>)}
    </div>
    <div className="overview board">
      <section className="card"><h2>پیشرفت به تفکیک معیار</h2>
        <div className="criterion-list">{criterionProgress.map(item => <button className="criterion-row" key={item.id} aria-pressed={criterion === String(item.id)}
          onClick={() => setCriterion(criterion === String(item.id) ? '' : String(item.id))}>
          <span>{item.title}<small>{fa.format(item.count)} پروژه یا گروه کاری</small></span>
          {item.count ? <Meter value={item.progress}/> : <span className="muted">—</span>}
        </button>)}</div>
      </section>
      <section className="card"><div className="section-head"><h2>صف بررسی مستندات</h2><span className="chip">{fa.format(data.pending)} در انتظار</span></div>
        {data.review_queue.length ? <ul className="queue">{data.review_queue.map(item => <li key={item.id}>
          <div><b>{item.name}</b><small>{item.title} · {item.task}</small><small>{formatDate.format(new Date(item.created))}</small></div>
          <button className="ghost" onClick={() => onOpen(item.project, item.id)}>بررسی</button>
        </li>)}</ul> : <p className="empty">مستندی در صف بررسی نیست. فایل‌های تازه‌بارگذاری‌شده اینجا نمایش داده می‌شوند.</p>}
        {data.pending > data.review_queue.length && <small>برای دیدن مستندات دیگر، زبانهٔ مستندات پروژه را باز کنید.</small>}
      </section>
    </div>
    <section className="card">
      <div className="section-head"><h2>پروژه‌ها و گروه‌های کاری</h2><span className="muted">{fa.format(projects.length)} مورد</span></div>
      <div className="filters">
        <input aria-label="جست‌وجوی پروژه یا مسئول" placeholder="جست‌وجوی پروژه یا مسئول" value={search} onChange={event => setSearch(event.target.value)}/>
        <select aria-label="معیار ارزیابی" value={criterion} onChange={event => setCriterion(event.target.value)}>
          <option value="">همه معیارها</option>{data.criteria.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </div>
      <div className="scroll"><table>
        <thead><tr><th>پروژه</th><th>معیار</th><th>مسئول</th><th>خط مبنا</th><th>پیشرفت مستند</th><th>نیازمند پیگیری</th></tr></thead>
        <tbody>{projects.map(project => <tr key={project.id}>
          <td><button className="link" onClick={() => onOpen(project.id)}>{project.title}</button><small>{fa.format(project.task_count)} فعالیت</small></td>
          <td>{project.criterion_title}</td><td>{project.owner}</td><td>{project.baseline === null ? '—' : percent(project.baseline)}</td>
          <td><Meter value={project.progress}/></td><td>{fa.format(project.overdue)} عقب‌افتاده<small>{fa.format(project.pending)} مستند در صف</small></td>
        </tr>)}</tbody>
      </table></div>
      {!projects.length && <p className="muted">پروژه‌ای با این فیلترها پیدا نشد.</p>}
    </section>
    {data.indicators.length > 0 && <details className="card indicator-catalog">
      <summary>فهرست بندها و شاخص‌های ارزیابی · {fa.format(indicators.length)} مورد</summary>
      <input aria-label="جست‌وجوی شاخص" placeholder="جست‌وجوی بند یا شاخص" value={indicatorSearch}
        onChange={event => setIndicatorSearch(event.target.value)}/>
      <div className="scroll"><table>
        <thead><tr><th>کد</th><th>عنوان</th><th>توضیحات ارزیابی</th></tr></thead>
        <tbody>{indicators.map(item => <tr key={item.code}>
          <td dir="ltr">{item.code}</td><td>{item.title}</td><td>{item.detail}</td>
        </tr>)}</tbody>
      </table></div>
      {!indicators.length && <p className="muted">بندی با این فیلترها پیدا نشد.</p>}
    </details>}

  </>;
}

const workflowLabels = {planned: 'برنامه‌ریزی‌شده', active: 'در حال اجرا', blocked: 'دارای مانع', done: 'تکمیل‌شده'};
const relevanceLabels = {relevant: 'مرتبط', partial: 'تا حدی مرتبط', unrelated: 'نامرتبط'};
const taskState = task => task.progress === 100 ? 'done' : task.workflow;
const overdue = (task, today) => Boolean(task.due && task.due < today && task.progress < 100);
const formatDue = due => new Intl.DateTimeFormat('fa-IR', {dateStyle: 'medium', timeZone: 'UTC'}).format(new Date(due));

function EvidenceTable({entries, indicators, onModal}) {
  if (!entries.length) return <p className="empty">مستندی در این بخش وجود ندارد.</p>;
  return <div className="scroll"><table>
    <thead><tr><th>مستند</th><th>شاخص ارزیابی</th><th>وضعیت بررسی</th><th>درصد پیشنهادی / تأییدشده</th><th>اقدام</th></tr></thead>
    <tbody>{entries.map(({file, task}) => <tr key={file.id}>
      <td><a href={'/api/evidence/' + file.id + '/download'}>{file.name}</a><small>{task.title} · {formatDate.format(new Date(file.created))}</small></td>
      <td>{indicators[file.indicator]?.title || '—'}{file.indicator && <small dir="ltr">{file.indicator}</small>}</td>
      <td><span className={'badge ' + file.status}>{evidenceStatus[file.status]}</span>{file.relevance && <small>{relevanceLabels[file.relevance]}</small>}</td>
      <td>{percent(file.claimed)} / {file.approved === null ? '—' : percent(file.approved)}</td>
      <td><button className="ghost" onClick={() => onModal({kind: 'review', file, task})}>{file.status === 'pending' ? 'بررسی مستند' : 'نتیجه و سوابق'}</button></td>
    </tr>)}</tbody>
  </table></div>;
}

function ProjectPage({project, indicators, onModal}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [tab, setTab] = useState('tasks');
  const [documentFilter, setDocumentFilter] = useState('');
  const [page, setPage] = useState(0);
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
  const tasks = project.tasks.filter(task =>
    [task.title, task.source_code, task.owner, ...task.indicators].join(' ').includes(query.trim())
    && (!filter || (filter === 'overdue' ? overdue(task, today) : taskState(task) === filter)));
  const entries = project.tasks.flatMap(task => task.evidence.map(file => ({task, file}))).sort((a, b) => b.file.id - a.file.id);
  const visiblePage = Math.min(page, Math.max(Math.ceil(tasks.length / 12) - 1, 0));
  const completed = project.tasks.filter(task => task.progress === 100).length;
  const late = project.tasks.filter(task => overdue(task, today)).length;
  const pending = entries.filter(({file}) => file.status === 'pending').length;
  return <>
    <div className="hero"><div><p className="eyebrow">{project.criterion_title}</p><h1>{project.title}</h1>
      <p>مسئول پروژه · {project.owner}</p></div>
      <div className="hero-actions"><button className="primary" onClick={() => onModal({kind: 'task'})}>＋ فعالیت جدید</button>
        <button className="ghost" onClick={() => onModal({kind: 'project', edit: true})}>ویرایش پروژه</button></div>
    </div>
    <div className="overview">
      <section className="card summary"><h2>وضعیت پروژه</h2><Meter value={project.progress}/>
        <div className="project-metrics">
          <div><small>خط مبنای اولیه</small><b>{project.baseline === null ? '—' : percent(project.baseline)}</b></div>
          <div><small>تکمیل‌شده / کل</small><b>{fa.format(completed)} / {fa.format(project.tasks.length)}</b></div>
          <div><small>عقب‌افتاده</small><b className={late ? 'danger' : ''}>{fa.format(late)}</b></div>
          <div><small>مستند در صف</small><b>{fa.format(pending)}</b></div>
        </div>
        {project.notes && <details className="history"><summary>شرح و گام‌های پروژه</summary><p>{project.notes}</p></details>}
      </section>
      <Trend history={project.history}/>
    </div>
    <section className="card">
      <nav className="switcher" aria-label="بخش‌های پروژه">
        <button aria-pressed={tab === 'tasks'} onClick={() => setTab('tasks')}>فعالیت‌ها <span>{fa.format(project.tasks.length)}</span></button>
        <button aria-pressed={tab === 'documents'} onClick={() => setTab('documents')}>مستندات <span>{fa.format(entries.length)}</span></button>
        <button aria-pressed={tab === 'guide'} onClick={() => setTab('guide')}>راهنمای اجرا</button>
      </nav>
      {tab === 'guide' && <Guide/>}
      {tab === 'documents' && <>
        <div className="section-head"><h2>پروندهٔ مستندات پروژه</h2><button className="primary" disabled={!project.tasks.length} onClick={() => onModal({kind: 'upload'})}>＋ بارگذاری مستند</button></div>
        {!project.tasks.length && <p className="muted">برای بارگذاری مستند، ابتدا یک فعالیت به پروژه اضافه کنید.</p>}
        <div className="filters"><select aria-label="وضعیت مستند" value={documentFilter} onChange={event => setDocumentFilter(event.target.value)}>
          <option value="">همهٔ مستندات</option>{Object.entries(evidenceStatus).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select></div>
        <EvidenceTable entries={entries.filter(({file}) => !documentFilter || file.status === documentFilter)} indicators={indicators} onModal={onModal}/>
      </>}
      {tab === 'tasks' && <>
        <div className="section-head"><h2>فعالیت‌های پروژه</h2><span className="muted">{fa.format(tasks.length)} نتیجه</span></div>
        <div className="filters">
          <input aria-label="جست‌وجوی فعالیت" placeholder="جست‌وجو با عنوان، مسئول یا کد بند" value={query} onChange={event => {setQuery(event.target.value); setPage(0);}}/>
          <select aria-label="وضعیت فعالیت" value={filter} onChange={event => {setFilter(event.target.value); setPage(0);}}>
            <option value="">همهٔ فعالیت‌ها</option>{Object.entries(workflowLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
            <option value="overdue">عقب‌افتاده</option>
          </select>
        </div>
        <div className="task-list">{tasks.slice(visiblePage * 12, (visiblePage + 1) * 12).map(task => <article className="task" key={task.id}>
          <div className="task-header">
            <div><b>{task.title}</b><small>{[task.source_code, task.owner, task.due && 'مهلت ' + formatDue(task.due), 'وزن ' + fa.format(task.weight)].filter(Boolean).join(' · ')}</small></div>
            <div className="task-status"><span className={'badge ' + taskState(task)}>{workflowLabels[taskState(task)]}</span>
              {overdue(task, today) && <span className="badge rejected">عقب‌افتاده</span>}<Meter value={task.progress}/></div>
          </div>
          <div className="task-body">
            {task.update_note && <p className="task-notes update-note">{task.update_note}</p>}
            <div className="actions"><button className="primary" onClick={() => onModal({kind: 'upload', task})}>↑ بارگذاری مستند</button>
              <button className="ghost" onClick={() => onModal({kind: 'workflow', task})}>به‌روزرسانی وضعیت</button>
              <button className="ghost" onClick={() => onModal({kind: 'task', task})}>ویرایش فعالیت</button></div>
            {!!task.updates.length && <details className="task-details">
              <summary>سوابق وضعیت فعالیت · {fa.format(task.updates.length)} ثبت</summary>
              <ul>{task.updates.map(item => <li key={item.id}>
                {formatDate.format(new Date(item.at))} · {workflowLabels[item.workflow]} {item.note}
              </li>)}</ul>
            </details>}
            <details className="task-details">
              <summary>شاخص‌ها و مستندات · {fa.format(task.evidence.length)} فایل</summary>
              {task.notes && <p className="task-notes">{task.notes}</p>}
              <div className="chips">{task.indicators.map(code => <span className="chip" key={code} title={indicators[code]?.detail}>{code} · {indicators[code]?.title}</span>)}</div>
              <EvidenceTable entries={task.evidence.map(file => ({file, task}))} indicators={indicators} onModal={onModal}/>
            </details>
          </div>
        </article>)}</div>
        {tasks.length > 12 && <div className="pagination">
          <button className="ghost" disabled={visiblePage === 0} onClick={() => setPage(visiblePage - 1)}>قبلی</button>
          <span>{fa.format(visiblePage + 1)} از {fa.format(Math.ceil(tasks.length / 12))}</span>
          <button className="ghost" disabled={(visiblePage + 1) * 12 >= tasks.length} onClick={() => setPage(visiblePage + 1)}>بعدی</button>
        </div>}
        {!tasks.length && <p className="empty">فعالیتی با این شرایط وجود ندارد.</p>}
      </>}
    </section>
  </>;
}

function Guide() {
  const steps = [
    ['تعریف فعالیت', 'مسئول، مهلت، وزن و بند ارزیابی را مشخص کنید. در شرح فعالیت بنویسید چه مدرکی باید ارائه شود.'],
    ['پیگیری اجرا', 'وضعیت فعالیت را به‌روز کنید. اگر مانعی وجود دارد، علت و اقدام بعدی را در یادداشت ثبت کنید.'],
    ['ارسال مستند', 'از روی کارت فعالیت یا زبانهٔ مستندات فایل را بارگذاری کنید. شاخص هدف، شمارهٔ صفحه یا بخش مرتبط و درصد تجمعی پیشنهادی را بنویسید.'],
    ['بررسی ارتباط و کفایت', 'فایل را باز کنید و عنوان شاخص و شرح فعالیت را با آن مقایسه کنید. نتیجهٔ ارتباط و درصدی را که فایل واقعاً پوشش می‌دهد ثبت کنید.'],
    ['پایش پیشرفت', 'درصد فعالیت از بیشترین درصد تجمعیِ مستندات تأییدشده و درصد پروژه از میانگین وزنی فعالیت‌ها به دست می‌آید. برای پیگیری تغییرات از نمودار و سوابق استفاده کنید.'],
  ];
  return <ol className="guide">{steps.map(([title, detail]) => <li key={title}><b>{title}</b><p>{detail}</p></li>)}</ol>;
}

function App() {
  const [data, setData] = useState(null);
  const [project, setProject] = useState(null);
  const [modal, setModal] = useState(null);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loadingProject, setLoadingProject] = useState(false);
  const requestId = useRef(0);

  function handleError(failure) {
    if (failure.status === 401) {
      setData(null);
      setProject(null);
      setModal(null);
      setLogin(true);
    } else {
      setError(failure.message);
    }
  }

  async function refresh(id) {
    const [nextData, nextProject] = await Promise.all([
      api('/dashboard'), id ? api('/projects/' + id) : Promise.resolve(null),
    ]);
    setData(nextData);
    setProject(nextProject);
    setLogin(false);
  }
  useEffect(() => { refresh().catch(handleError); }, []);

  async function open(id, evidenceId) {
    const current = ++requestId.current;
    setError('');
    setLoadingProject(true);
    try {
      const result = await api('/projects/' + id);
      if (current === requestId.current) {
        setProject(result);
        if (evidenceId) {
          const task = result.tasks.find(item => item.evidence.some(file => file.id === evidenceId));
          const file = task?.evidence.find(item => item.id === evidenceId);
          if (file) setModal({kind: 'review', task, file});
        }
        window.scrollTo(0, 0);
      }
    } catch (failure) {
      if (current === requestId.current) handleError(failure);
    } finally {
      if (current === requestId.current) setLoadingProject(false);
    }
  }

  function goHome() {
    requestId.current++;
    setProject(null);
    setNotice('');
    setLoadingProject(false);
    setError('');
  }

  async function save(path, method, body, projectId = project?.id) {
    let result;
    try {
      result = await api(path, method, body);
    } catch (failure) {
      if (failure.status === 401) handleError(failure);
      throw failure;
    }
    setModal(null);
    setNotice('تغییرات ثبت شد.');
    await refresh(path === '/projects' ? result.id : projectId).catch(handleError);
  }

  if (login) return <main className="login">
    <div className="card"><div className="logo" aria-hidden="true">ت</div><h1>سامانه تعالی سازمانی</h1>
      <p className="muted">برای دسترسی به پروژه‌ها و مستندات وارد شوید.</p>
      <Form label="ورود به سامانه" onSubmit={async values => {await api('/login', 'POST', {password: values.get('password')}); await refresh();}}>
        <Field label="رمز عبور"><input name="password" type="password" required autoComplete="current-password" dir="ltr"/></Field>
      </Form>
    </div>
  </main>;

  const indicators = Object.fromEntries((data?.indicators || []).map(indicator => [indicator.code, indicator]));
  const task = modal?.task;
  return <>
    <header><div className="top"><button className="brand" onClick={goHome}><span className="logo" aria-hidden="true">ت</span> سامانه تعالی سازمانی</button>
      {data && <button className="signout" onClick={async () => {
        try {
          await api('/logout', 'POST', {});
          goHome();
          setData(null);
          setLogin(true);
        } catch (failure) { handleError(failure); }
      }}>خروج</button>}
    </div></header>
    <main className="workspace">
      {notice && <p role="status" className="notice">{notice} <button className="link" onClick={() => setNotice('')}>بستن</button></p>}
      {error && <p role="alert" className="error">{error} <button className="link" onClick={() => {setError(''); refresh(project?.id).catch(handleError);}}>تلاش دوباره</button></p>}
      {loadingProject && <p role="status" className="muted">در حال بارگیری پروژه…</p>}
      {!data && !error && <p role="status">در حال بارگیری سامانه…</p>}
      {data && (project ? <>
        <button className="link back" onClick={goHome}>← بازگشت به داشبورد</button>
        <ProjectPage key={project.id} project={project} indicators={indicators} onModal={setModal}/>
      </> : <Dashboard data={data} onOpen={open} onCreate={() => setModal({kind: 'project'})}/>)}
    </main>
    {modal && <Dialog title={{project: modal.edit ? 'ویرایش پروژه' : 'پروژه جدید', task: task ? 'ویرایش فعالیت' : 'فعالیت جدید', upload: 'بارگذاری مستند', review: 'بررسی مستند', workflow: 'به‌روزرسانی وضعیت'}[modal.kind]}
      onClose={() => setModal(null)}>
      {modal.kind === 'project' && <Form onSubmit={values => save(modal.edit ? '/projects/' + project.id : '/projects',
        modal.edit ? 'PUT' : 'POST', {...Object.fromEntries(values), criterion: modal.edit ? project.criterion : Number(values.get('criterion'))})}>
        <Field label="عنوان پروژه"><input name="title" maxLength="250" required defaultValue={modal.edit ? project.title : ''}/></Field>
        <Field label="مسئول پروژه"><input name="owner" maxLength="250" required defaultValue={modal.edit ? project.owner : ''}/></Field>
        {!modal.edit && <Field label="معیار ارزیابی"><select name="criterion" required>{data.criteria.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></Field>}
        <Field label="شرح پروژه"><textarea name="notes" maxLength="4000" defaultValue={modal.edit ? project.notes : ''}/></Field>
      </Form>}
      {modal.kind === 'task' && <Form onSubmit={values => save(task ? '/tasks/' + task.id : '/projects/' + project.id + '/tasks',
        task ? 'PUT' : 'POST', {...Object.fromEntries(values), weight: Number(values.get('weight')), due: values.get('due') || null, indicator: values.get('indicator') || null})}>
        <Field label="عنوان فعالیت"><input name="title" maxLength="250" required defaultValue={task?.title}/></Field>
        <Field label="مسئول فعالیت"><input name="owner" maxLength="250" required defaultValue={task?.owner || project.owner}/></Field>
        <div className="form-grid">
          <Field label="وزن در پیشرفت پروژه"><input type="number" name="weight" min="1" max="100" defaultValue={task?.weight || 1} required/></Field>
          <Field label="مهلت (میلادی)"><input type="date" name="due" defaultValue={task?.due || ''}/></Field>
        </div>
        <Field label="بند ارزیابی"><select name="indicator" defaultValue={task?.indicator || ''}>
          <option value="">انتخاب هنگام ثبت مستند</option>
          {data.indicators.filter(item => item.criterion === project.criterion).map(item => <option key={item.code} value={item.code}>{item.code} · {item.title}</option>)}
        </select></Field>
        <Field label="شرح و مستندات مورد انتظار"><textarea name="notes" maxLength="4000" defaultValue={task?.notes}/></Field>
      </Form>}
      {modal.kind === 'workflow' && <Form onSubmit={values => save('/tasks/' + task.id + '/workflow', 'PUT', Object.fromEntries(values))}>
        <p className="muted">{task.title}</p>
        <Field label="وضعیت اجرایی"><select name="workflow" defaultValue={task.workflow}>
          {Object.entries(workflowLabels).filter(([value]) => value !== 'done').map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select></Field>
        <Field label="آخرین وضعیت، مانع یا اقدام بعدی"><textarea name="update_note" maxLength="2000" defaultValue={task.update_note}/></Field>
      </Form>}
      {modal.kind === 'upload' && <UploadForm task={task} project={project} indicators={indicators}
        onSave={(target, values) => save('/tasks/' + target.id + '/evidence', 'POST', values)}/>}
      {modal.kind === 'review' && <ReviewForm file={modal.file} task={task} indicator={indicators[modal.file.indicator]}
        onSave={payload => save('/evidence/' + modal.file.id + '/review', 'PUT', payload)}/>}
    </Dialog>}
  </>;
}

function UploadForm({task, project, indicators, onSave}) {
  const [taskId, setTaskId] = useState(task?.id ?? project.tasks[0]?.id);
  const [code, setCode] = useState(task?.indicators.length === 1 ? task.indicators[0] : '');
  const target = project.tasks.find(item => item.id === taskId);
  const allowed = target.indicators.length ? target.indicators.map(item => indicators[item]).filter(Boolean)
    : Object.values(indicators).filter(item => item.criterion === project.criterion);
  return <Form label="ارسال برای بررسی" onSubmit={values => onSave(target, values)}>
    {task ? <p className="muted">{task.title}</p> : <Field label="فعالیت"><select value={taskId} onChange={event => {setTaskId(Number(event.target.value)); setCode('');}}>
      {project.tasks.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select></Field>}
    {allowed.length > 0 && <>
      <Field label="شاخص ارزیابی"><select name="indicator" value={code} onChange={event => setCode(event.target.value)} required>
        <option value="">شاخص مورد استناد را انتخاب کنید</option>
        {allowed.map(item => <option key={item.code} value={item.code}>{item.code} · {item.title}</option>)}
      </select></Field>
      {indicators[code]?.detail && <p className="hint">{indicators[code].detail}</p>}
      <Field label="ارتباط مستند با شاخص"><textarea name="explanation" maxLength="2000" required placeholder="شماره صفحه یا بخش مرتبط و آنچه مستند اثبات می‌کند"/></Field>
    </>}
    <Field label="فایل مستند (حداکثر ۲۰ مگابایت)"><input name="file" type="file" accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg,.txt,.csv" required/></Field>
    <Field label="درصد تجمعی پیشرفت پیشنهادی برای فعالیت"><input type="number" name="claimed" min="0" max="100" required/></Field>
  </Form>;
}

function ReviewForm({file, task, indicator, onSave}) {
  const [status, setStatus] = useState(file.status === 'rejected' ? 'rejected' : 'approved');
  const [relevance, setRelevance] = useState(file.relevance || '');
  const assessment = file.assessment;
  return <Form onSubmit={values => onSave({status, relevance: relevance || null,
    approved: status === 'approved' ? Number(values.get('approved')) : null, note: values.get('note')})}>
    <p><a href={'/api/evidence/' + file.id + '/download'}>{file.name} · دریافت فایل</a></p>
    {indicator && <div className="hint">
      <b>{indicator.code} · {indicator.title}</b>
      <p>{indicator.detail}</p><p><b>شرح ارسال‌کننده </b>{file.explanation}</p>
      <p><b>تطبیق واژگان داخل فایل </b>{assessment.text_available ? (assessment.file_matches.join('، ') || 'واژهٔ مشترک پیدا نشد') : 'متن قابل استخراج نبود. فایل را دستی بررسی کنید.'}</p>
      <p><b>واژگان مشترک در نام و شرح </b>{assessment.declared_matches?.join('، ') || '—'}</p>
    </div>}
    {task?.notes && <details className="history"><summary>مستندات مورد انتظار فعالیت</summary><p>{task.notes}</p></details>}
    {indicator && <Field label="ارتباط پس از بررسی فایل"><select value={relevance} required onChange={event => {
      setRelevance(event.target.value);
      if (event.target.value === 'unrelated') setStatus('rejected');
    }}>
      <option value="">نتیجه را انتخاب کنید</option>
      {Object.entries(relevanceLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
    </select></Field>}
    <Field label="تصمیم"><select value={status} onChange={event => setStatus(event.target.value)}>
      <option value="approved" disabled={relevance === 'unrelated'}>تأیید</option><option value="rejected">رد</option>
    </select></Field>
    {status === 'approved' && <Field label="درصد تجمعی تأییدشده برای فعالیت"><input type="number" name="approved" min="0" max="100" defaultValue={file.approved ?? file.claimed} required/></Field>}
    <Field label="یادداشت بررسی"><textarea name="note" maxLength="2000" required={status === 'rejected' || relevance === 'partial'} defaultValue={file.note}/></Field>
    {!!file.reviews.length && <details className="history"><summary>سوابق تصمیم‌های قبلی</summary>
      <ul>{file.reviews.map(item => <li key={item.id}>{formatDate.format(new Date(item.at))} · {evidenceStatus[item.status]} {item.approved === null ? '' : percent(item.approved)} {item.note}</li>)}</ul>
    </details>}
  </Form>;
}

createRoot(document.getElementById('root')).render(<App/>);
