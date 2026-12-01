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
  const recorded = data.projects.filter(project => project.baseline !== null);
  const tracked = data.projects.filter(project => project.task_count);
  const average = tracked.length ? tracked.reduce((sum, project) => sum + project.progress, 0) / tracked.length : 0;
  return <>
    <div className="hero"><div><p className="eyebrow">مدیریت تعالی سازمانی</p><h1>داشبورد کنترل پروژه</h1>
      <p>پایش پروژه‌های بهبود و پیشرفت به تفکیک معیارهای ارزیابی</p></div>
      <button className="primary" onClick={onCreate}>＋ پروژه جدید</button>
    </div>
    <div className="stats">
      {[
        ['پروژه‌های دارای خط مبنا', fa.format(recorded.length)],
        ['پروژه‌ها و گروه‌های کاری', fa.format(data.projects.length)],
        ['میانگین پیشرفت مستند پروژه‌ها و گروه‌ها', percent(average)],
        ['مستندات در انتظار بررسی', fa.format(data.pending)],
      ].map(([label, value]) => <div className="card stat" key={label}><span>{label}</span><strong>{value}</strong></div>)}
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
        <thead><tr><th>پروژه</th><th>معیار</th><th>مسئول</th><th>خط مبنا</th><th>پیشرفت مستند</th></tr></thead>
        <tbody>{projects.map(project => <tr key={project.id}>
          <td><button className="link" onClick={() => onOpen(project.id)}>{project.title}</button><small>{fa.format(project.task_count)} فعالیت</small></td>
          <td>{project.criterion_title}</td><td>{project.owner}</td><td>{project.baseline === null ? '—' : percent(project.baseline)}</td>
          <td><Meter value={project.progress}/></td>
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

function ProjectPage({project, indicators, onModal}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const tasks = project.tasks.filter(task =>
    [task.title, task.source_code, task.owner, ...task.indicators].join(' ').includes(query.trim())
    && (filter !== 'pending' || task.evidence.some(file => file.status === 'pending'))
    && (filter !== 'incomplete' || task.progress < 100));
  return <>
    <div className="hero"><div><p className="eyebrow">{project.criterion_title}</p><h1>{project.title}</h1>
      <p>{project.owner} · {fa.format(project.tasks.length)} فعالیت</p></div>
      <button className="primary" onClick={() => onModal({kind: 'task'})}>＋ فعالیت جدید</button>
    </div>
    <div className="overview">
      <section className="card summary"><h2>وضعیت پروژه</h2><Meter value={project.progress}/>
        <p>خط مبنای گزارش اولیه <b>{project.baseline === null ? '—' : percent(project.baseline)}</b></p>
        <p className="muted">درصد پروژه بر اساس میانگین وزنی پیشرفت تأییدشدهٔ فعالیت‌ها محاسبه می‌شود.</p>
        {project.notes && <p className="muted">{project.notes}</p>}
      </section>
      <Trend history={project.history}/>
    </div>
    <section className="card">
      <div className="section-head"><h2>فعالیت‌ها و مستندات</h2><span className="muted">{fa.format(tasks.length)} فعالیت</span></div>
      <div className="filters">
        <input aria-label="جست‌وجوی فعالیت" placeholder="جست‌وجو با عنوان، مسئول یا کد بند" value={query} onChange={event => setQuery(event.target.value)}/>
        <select aria-label="وضعیت فعالیت" value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="">همه فعالیت‌ها</option><option value="pending">مستند در انتظار بررسی</option><option value="incomplete">فعالیت‌های تکمیل‌نشده</option>
        </select>
      </div>
      <div className="task-list">{tasks.map(task => <details className="task" key={task.id}>
        <summary><div><b>{task.title}</b><small>{[task.source_code, task.owner, task.due && 'مهلت ' + task.due, 'وزن ' + fa.format(task.weight)].filter(Boolean).join(' · ')}</small></div>
          <span className="task-meta">{fa.format(task.evidence.length)} مستند</span><Meter value={task.progress}/></summary>
        <div className="task-body">
          {task.notes && <p className="task-notes">{task.notes}</p>}
          <div className="chips">{task.indicators.map(code => <span className="chip" key={code} title={indicators[code]?.detail}>{code} · {indicators[code]?.title}</span>)}</div>
          <div className="actions"><button className="primary" onClick={() => onModal({kind: 'upload', task})}>بارگذاری مستند</button>
            <button className="ghost" onClick={() => onModal({kind: 'task', task})}>ویرایش فعالیت</button></div>
          {task.evidence.length > 0 && <div className="scroll"><table>
            <thead><tr><th>مستند و زمان ثبت</th><th>پیشنهادی</th><th>وضعیت</th><th>تأییدشده</th><th>بررسی</th></tr></thead>
            <tbody>{task.evidence.map(file => <tr key={file.id}>
              <td><a href={'/api/evidence/' + file.id + '/download'}>{file.name}</a><small>{formatDate.format(new Date(file.created))}</small></td>
              <td>{percent(file.claimed)}</td><td><span className={'badge ' + file.status}>{evidenceStatus[file.status]}</span>{file.note && <small>{file.note}</small>}</td>
              <td>{file.approved === null ? '—' : percent(file.approved)}</td>
              <td><button className="ghost" onClick={() => onModal({kind: 'review', file})}>ثبت بررسی</button></td>
            </tr>)}</tbody>
          </table></div>}
        </div>
      </details>)}</div>
      {!tasks.length && <p className="muted">فعالیتی برای نمایش وجود ندارد.</p>}
    </section>
  </>;
}

function App() {
  const [data, setData] = useState(null);
  const [project, setProject] = useState(null);
  const [modal, setModal] = useState(null);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState('');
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

  async function open(id) {
    const current = ++requestId.current;
    setError('');
    setLoadingProject(true);
    try {
      const result = await api('/projects/' + id);
      if (current === requestId.current) {
        setProject(result);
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
      {error && <p role="alert" className="error">{error} <button className="link" onClick={() => {setError(''); refresh(project?.id).catch(handleError);}}>تلاش دوباره</button></p>}
      {loadingProject && <p role="status" className="muted">در حال بارگیری پروژه…</p>}
      {!data && !error && <p role="status">در حال بارگیری سامانه…</p>}
      {data && (project ? <>
        <button className="link back" onClick={goHome}>← بازگشت به داشبورد</button>
        <ProjectPage key={project.id} project={project} indicators={indicators} onModal={setModal}/>
      </> : <Dashboard data={data} onOpen={open} onCreate={() => setModal({kind: 'project'})}/>)}
    </main>
    {modal && <Dialog title={{project: 'پروژه جدید', task: task ? 'ویرایش فعالیت' : 'فعالیت جدید', upload: 'بارگذاری مستند', review: 'بررسی مستند'}[modal.kind]}
      onClose={() => setModal(null)}>
      {modal.kind === 'project' && <Form onSubmit={values => save('/projects', 'POST', {...Object.fromEntries(values), criterion: Number(values.get('criterion'))})}>
        <Field label="عنوان پروژه"><input name="title" maxLength="250" required/></Field>
        <Field label="مسئول پروژه"><input name="owner" maxLength="250" required/></Field>
        <Field label="معیار ارزیابی"><select name="criterion" required>{data.criteria.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></Field>
        <Field label="شرح پروژه"><textarea name="notes" maxLength="4000"/></Field>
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
          <option value="">انتخاب اختیاری</option>
          {data.indicators.filter(item => item.criterion === project.criterion).map(item => <option key={item.code} value={item.code}>{item.code} · {item.title}</option>)}
        </select></Field>
        <Field label="شرح و مستندات مورد انتظار"><textarea name="notes" maxLength="4000" defaultValue={task?.notes}/></Field>
      </Form>}
      {modal.kind === 'upload' && <Form label="ارسال برای بررسی" onSubmit={values => save('/tasks/' + task.id + '/evidence', 'POST', values)}>
        <p className="muted">{task.title}</p>
        <Field label="فایل مستند (حداکثر ۲۰ مگابایت)"><input name="file" type="file" accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg,.txt,.csv" required/></Field>
        <Field label="درصد تجمعی پیشرفت پیشنهادی برای فعالیت"><input type="number" name="claimed" min="0" max="100" required/></Field>
      </Form>}
      {modal.kind === 'review' && <ReviewForm file={modal.file} onSave={payload => save('/evidence/' + modal.file.id + '/review', 'PUT', payload)}/>}
    </Dialog>}
  </>;
}

function ReviewForm({file, onSave}) {
  const [status, setStatus] = useState(file.status === 'rejected' ? 'rejected' : 'approved');
  return <Form onSubmit={values => onSave({status, approved: status === 'approved' ? Number(values.get('approved')) : null, note: values.get('note')})}>
    <p><a href={'/api/evidence/' + file.id + '/download'}>{file.name}</a></p>
    <Field label="تصمیم"><select value={status} onChange={event => setStatus(event.target.value)}>
      <option value="approved">تأیید</option><option value="rejected">رد</option>
    </select></Field>
    {status === 'approved' && <Field label="درصد تجمعی تأییدشده برای فعالیت"><input type="number" name="approved" min="0" max="100" defaultValue={file.approved ?? file.claimed} required/></Field>}
    <Field label="یادداشت بررسی"><textarea name="note" maxLength="2000" defaultValue={file.note}/></Field>
  </Form>;
}

createRoot(document.getElementById('root')).render(<App/>);
