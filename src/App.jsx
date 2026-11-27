import { Component, useCallback, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, Check, ChevronRight, Clock3, Eye, EyeOff, MapPin, Moon, Search, Settings as SettingsIcon, Share2, Sun, Ticket, X } from 'lucide-react'
import QRCode from 'qrcode'
import QrScanner from 'qr-scanner'
import bcrypt from 'bcryptjs'
import './App.css'
import { DEMO_STORAGE_KEY as DATA_KEY, loadDemoData, resetDemoData, saveDemoData } from './services/demoStore'
import { feePaise, finalPricePaise, formatPaise } from './utils/money'
import { canCancel, cancelRefundPaise, holdExpiry, canChooseSeatCount } from './utils/rules'
import { createSeatLayout, getSeatRows, isEventSoldOut, sortSeatLabels } from './utils/seatMap'
import {
  acceptWaitlistOffer,
  cancelTicket,
  claimShowChangeRefund,
  completeHold,
  createSeatHold,
  getActiveHold,
  getActiveWaitlistEntry,
  getTicketRefunds,
  getTicketRefundTotalPaise,
  joinWaitlist,
  leaveWaitlist,
  processExpiredReservations,
  releaseHold,
} from './utils/reservations'
import { cancelOrganiserEvent, checkInTicket } from './utils/organiserEvents'
import { getAccountDeletionBlockers, nextFailedAttemptState } from './utils/accountRules'
import { getTicketGroups, isBookingOwner, restoreAvailableSeats, shouldShowTicketQr } from './utils/ticketViews'
import {
  getEventStartsAt,
  getIndiaDateTimeInputs,
  hasMaterialShowChange,
  hasEventChanges,
  isEventBookable,
  isCustomerVisibleEvent,
  publishEvent,
  upsertEvent,
  validateEventForPublish,
} from './utils/eventEditor'

function code(prefix) {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return `${prefix}-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16).toUpperCase()}`
}
function dateLabel(iso) {
  const d = new Date(iso)
  const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' }).format(d)
  const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', timeZone: 'Asia/Kolkata' }).format(d)
  const month = new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' }).format(d)
  let time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).format(d)
  time = time.replace(/\s?am/i, ' AM').replace(/\s?pm/i, ' PM')
  return `${weekday}, ${day} ${month} · ${time}`
}
function eventMapUrl(existing, venue, city) {
  if (existing&&existing.venue===venue&&existing.city===city) return existing.mapUrl
  if (!venue.trim()) return existing?.mapUrl||''
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue.trim()} ${city}`)}`
}
function useData() {
  const [data, setData] = useState(loadDemoData)
  const dataRef = useRef(data)
  useEffect(() => {
    const setCurrentData = (next) => {
      dataRef.current = next
      setData(next)
    }
    const custom = (event) => setCurrentData(event.detail || loadDemoData())
    const storage = (event) => { if (event.key === DATA_KEY) setCurrentData(loadDemoData()) }
    window.addEventListener('fairseat-data', custom)
    window.addEventListener('storage', storage)
    return () => { window.removeEventListener('fairseat-data', custom); window.removeEventListener('storage', storage) }
  }, [])
  const update = async (updater) => {
    const next = updater(structuredClone(dataRef.current))
    await saveDemoData(next)
    dataRef.current = next
    setData(next)
  }
  const processExpirations = useCallback(async () => {
    const result = processExpiredReservations(dataRef.current)
    if (!result.changed) return false
    await saveDemoData(result.data)
    dataRef.current = result.data
    setData(result.data)
    return true
  }, [])
  return [data, update, processExpirations]
}
function useTheme() {
  const [choice, setChoice] = useState(() => { try { return localStorage.getItem('theme') || 'system' } catch { return 'system' } })
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const appliedTheme = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice

  useEffect(() => {
    const preference = matchMedia('(prefers-color-scheme: dark)')
    const updateSystemTheme = (event) => setSystemDark(event.matches)
    preference.addEventListener('change', updateSystemTheme)
    return () => preference.removeEventListener('change', updateSystemTheme)
  }, [])

  useEffect(() => {
    if (choice === 'system') {
      try { localStorage.removeItem('theme') } catch {}
    } else { try { localStorage.setItem('theme', choice) } catch {} }
    document.documentElement.dataset.theme = appliedTheme
  }, [choice, appliedTheme])
  return [choice, setChoice, appliedTheme]
}

class RouteErrorBoundary extends Component {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, info) {
    console.error('Page rendering failed', error, info)
  }

  render() {
    if (this.state.hasError) {
      return <div className="page empty-state error-fallback"><h1>Something went wrong</h1><Link className="primary-button" to="/">Go home</Link></div>
    }
    return this.props.children
  }
}

function Shell() {
  const [data, update, processExpirations] = useData()
  const [choice, setChoice, appliedTheme] = useTheme()
  const [menu, setMenu] = useState(false)
  const [reservationError, setReservationError] = useState('')
  const menuRef = useRef(null)
  const processExpirationsRef = useRef(processExpirations)
  const processingRef = useRef(false)
  const location = useLocation()
  const navigate = useNavigate()
  const account = data.accounts.find((item) => item.id === data.session?.accountId)
  const activeHold = account ? getActiveHold(data, account.id) : null
  useEffect(() => setMenu(false), [location.pathname])
  useEffect(() => {
    let mounted = true
    const process = async () => {
      if (processingRef.current) return
      processingRef.current = true
      try {
        await processExpirationsRef.current()
        if (mounted) setReservationError('')
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Unknown error'
        if (mounted) setReservationError(`Reservations could not be updated: ${detail}`)
      } finally {
        processingRef.current = false
      }
    }
    void process()
    const timer = setInterval(() => { void process() }, 1000)
    return () => {
      mounted = false
      clearInterval(timer)
    }
  }, [])
  useEffect(() => {
    const outside = (event) => { if (!menuRef.current?.contains(event.target)) setMenu(false) }
    const escape = (event) => { if (event.key === 'Escape') setMenu(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [])
  const toggleTheme = () => setChoice(appliedTheme === 'dark' ? 'light' : 'dark')
  return (
    <div className="app-shell">
      <header className="shared-header">
        <Link className="brand-link" to="/" aria-label="FairSeat home">
          <img className="logo-light" src="/logo.svg" alt="FairSeat" onError={(event) => { event.currentTarget.style.display = 'none' }} />
          <img className="logo-dark" src="/logo-dark.svg" alt="FairSeat" onError={(event) => { event.currentTarget.style.display = 'none' }} />
        </Link>
        <nav className="desktop-nav"><Link to="/">Events</Link><Link to="/tickets">My tickets</Link><Link to="/settings">Settings</Link>{account?.role === 'organiser' && <Link to="/organiser">Organiser</Link>}</nav>
        <button className="icon-button" onClick={toggleTheme} aria-label={appliedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>{appliedTheme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}</button>
        {account ? <div className="account-menu" ref={menuRef}><button className="avatar" onClick={() => setMenu((value) => !value)} aria-expanded={menu} aria-label="Open account menu">{account.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</button>{menu && <div className="account-popover"><strong>{account.name}</strong><Link to="/tickets">My tickets</Link><Link to="/settings">Settings</Link>{account.role === 'organiser' && <Link to="/organiser">Organiser</Link>}<button onClick={async () => { await update((draft) => { draft.session = null; return draft }); navigate('/') }}>Sign out</button></div>}</div> : <Link className="signin-link" to="/signin">Sign in</Link>}
      </header>
      {account && activeHold && (
        <div className="resume-banner" role="status">
          <span>Seats are held for checkout.</span>
          <Link to={`/checkout/${activeHold.id}`}>Resume checkout</Link>
          <button className="text-button" onClick={async () => {
            try {
              await update((draft) => releaseHold(draft, activeHold.id))
            } catch (error) {
              const detail = error instanceof Error ? error.message : 'Unknown error'
              setReservationError(`Seats could not be released: ${detail}`)
            }
          }}>Release seats</button>
        </div>
      )}
      {reservationError && <div className="error-banner app-system-error" role="alert">{reservationError}</div>}
      <main>
        <RouteErrorBoundary key={`${location.pathname}${location.search}`}>
          <Routes>
            <Route path="/" element={<Home data={data} update={update} />} />
            <Route path="/events/:id" element={<SeatMap data={data} update={update} account={account} />} />
            <Route path="/checkout/:holdId" element={<Checkout data={data} update={update} account={account} />} />
            <Route path="/booking/:id" element={<Booking data={data} account={account} />} />
            <Route path="/tickets" element={<Tickets data={data} update={update} account={account} />} />
            <Route path="/tickets/:id" element={<TicketDetail data={data} update={update} account={account} />} />
            <Route path="/settings" element={<Settings data={data} update={update} account={account} choice={choice} setChoice={setChoice} />} />
            <Route path="/signin" element={<Auth data={data} update={update} mode="signin" />} />
            <Route path="/register" element={<Auth data={data} update={update} mode="register" />} />
            <Route path="/forgot-password" element={<Forgot data={data} update={update} />} />
            <Route path="/reset-password" element={<Reset data={data} update={update} />} />
            <Route path="/help" element={<Policy type="help" reset={() => resetDemoData()} />} />
            <Route path="/terms" element={<Policy type="terms" />} />
            <Route path="/privacy" element={<Policy type="privacy" />} />
            <Route path="/refund-rules" element={<Policy type="refund" />} />
            <Route path="/organiser" element={<OrganiserGuard account={account}><Organiser data={data} update={update} account={account} /></OrganiserGuard>} />
            <Route path="/organiser/events/new" element={<OrganiserGuard account={account}><EventEditor data={data} update={update} account={account} /></OrganiserGuard>} />
            <Route path="/organiser/events/:id" element={<OrganiserGuard account={account}><EventEditor data={data} update={update} account={account} /></OrganiserGuard>} />
            <Route path="/organiser/checkin" element={<OrganiserGuard account={account}><CheckIn data={data} update={update} account={account} /></OrganiserGuard>} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </RouteErrorBoundary>
      </main>
      <nav className="mobile-nav" aria-label="Primary navigation"><Link to="/" className={location.pathname === '/' ? 'active' : ''}><CalendarDays size={20} /><span>Events</span></Link><Link to="/tickets" className={location.pathname.startsWith('/tickets') ? 'active' : ''}><Ticket size={20} /><span>My tickets</span></Link><Link to="/settings" className={location.pathname === '/settings' ? 'active' : ''}><SettingsIcon size={20} /><span>Settings</span></Link></nav>
      <footer className="page-footer">Demo data: these shows are not real</footer>
    </div>
  )
}

function Home({ data, update }) {
  const [query,setQuery]=useState('')
  const [chip,setChip]=useState('All events')
  const [city,setCity]=useState(()=>{try{return localStorage.getItem('fairseat.city')||'All cities'}catch{return'All cities'}})
  const [venue,setVenue]=useState(()=>{try{return localStorage.getItem('fairseat.venue')||'All venues'}catch{return'All venues'}})
  const now=new Date()
  const venues=[...new Set(data.events.filter((e)=>e.status==='published'&&(city==='All cities'||e.city===city)).map((e)=>e.venue))]
  const shown=data.events.filter((e)=>{
    if(e.status!=='published'||new Date(e.startsAt)<=now)return false
    if(!`${e.title} ${e.venue} ${e.city}`.toLowerCase().includes(query.toLowerCase()))return false
    if(city!=='All cities'&&e.city!==city)return false
    if(venue!=='All venues'&&e.venue!==venue)return false
    if(chip==='Theatre'&&e.type!=='Theatre')return false
    if(chip==='Music'&&e.type!=='Music')return false
    if(chip==='This week'&&new Date(e.startsAt)>new Date(now.getTime()+7*86400000))return false
    return true
  })
  const clear=()=>{setQuery('');setChip('All events');setCity('All cities');setVenue('All venues');try{localStorage.removeItem('fairseat.city');localStorage.removeItem('fairseat.venue')}catch{}}
  return <div className="page home-page"><div className="location-row"><div><span className="eyebrow">Discover local shows</span><h1>Find your next show</h1></div><label className="city-picker">City<select value={city} onChange={(e)=>{setCity(e.target.value);setVenue('All venues');try{localStorage.setItem('fairseat.city',e.target.value);localStorage.setItem('fairseat.venue','All venues')}catch{}}}><option>All cities</option><option>Pune</option><option>Mumbai</option></select></label></div>
    <label className="search-box"><Search size={18}/><span className="sr-only">Search events</span><input value={query} onChange={(e)=>setQuery(e.target.value)} placeholder="Search events, venues or cities"/></label>
    <div className="filter-row">{['All events','This week','Theatre','Music'].map((label)=><button key={label} className={chip===label?'filter active':'filter'} aria-pressed={chip===label} onClick={()=>setChip(label)}>{label}</button>)}<label className="venue-filter">Venue<select value={venue} onChange={(e)=>{setVenue(e.target.value);try{localStorage.setItem('fairseat.venue',e.target.value)}catch{}}}><option>All venues</option>{venues.map((item)=><option key={item}>{item}</option>)}</select></label></div>
    {shown.length?<div className="event-grid">{shown.map((e)=>{const sold=isEventSoldOut(e);return <Link key={e.id} className={`event-card ${e.type.toLowerCase()}`} to={`/events/${e.id}`}><div className="event-art"><span className="category">{e.type}</span><div className={`artwork ${e.type.toLowerCase()}`}><i/><i/><i/></div></div><div className="event-content"><div><h2>{e.title}</h2><p><CalendarDays size={15}/>{dateLabel(e.startsAt)}</p><p><MapPin size={15}/>{e.venue}, {e.city}</p></div><div className="event-price"><span>{sold?'Sold out':'from'}</span><strong>{formatPaise(finalPricePaise(e.pricePaise))}</strong></div></div></Link>})}</div>:<div className="empty-state"><CalendarDays size={32}/><h2>No shows found</h2><p>Try another city, venue or filter.</p><button className="primary-button" onClick={clear}>Clear filters</button></div>}
  </div>
}

function SeatMap({data,update,account}) {
  const {id}=useParams(); const navigate=useNavigate(); const location=useLocation()
  const event=[...data.events,data.pastEvent].find((e)=>e.id===id)
  const pendingSelection=data.pendingSelection?.eventId===id?data.pendingSelection:null
  const restoredSeats=restoreAvailableSeats(event,pendingSelection)
  const [selected,setSelected]=useState(()=>restoredSeats)
  const [error,setError]=useState(()=>pendingSelection&&restoredSeats.length<pendingSelection.seats.length?'Some selected seats are no longer available. Please choose again.':'')
  const [share,setShare]=useState('')
  const seatScrollRef=useRef(null)
  const seatMapRef=useRef(null)
  const [seatMapOverflow,setSeatMapOverflow]=useState(false)
  useEffect(()=>{
    if(!pendingSelection||!account)return
    void update((draft)=>{
      if(draft.pendingSelection?.eventId===id)draft.pendingSelection=undefined
      return draft
    }).catch((clearError)=>{
      const detail=clearError instanceof Error?clearError.message:'Unknown error'
      setError(`Saved seat selection could not be cleared: ${detail}`)
    })
  },[pendingSelection,id,account,update])
  useEffect(()=>{
    const viewport=seatScrollRef.current
    if(!viewport)return undefined
    const measure=()=>setSeatMapOverflow(viewport.scrollWidth>viewport.clientWidth)
    measure()
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure)
    observer?.observe(viewport)
    if(seatMapRef.current)observer?.observe(seatMapRef.current)
    window.addEventListener('resize',measure)
    return ()=>{
      observer?.disconnect()
      window.removeEventListener('resize',measure)
    }
  },[event?.id,event?.seats])
  if(!isCustomerVisibleEvent(event))return <NotFound/>
  if(!isEventBookable(event))return <div className="page empty-state">
    <h1>Booking is closed</h1>
    <p>This event is no longer available for booking.</p>
    <Link className="primary-button" to="/">Browse events</Link>
  </div>
  const soldOut=isEventSoldOut(event)
  const toggle=(row,number)=>{
    const label=`${row}${number}`; const state=event.seats[row][number]
    if(state==='held'||state==='booked'||state==='offered')return
    setSelected((current)=>{
      if(current.includes(label))return current.filter((item)=>item!==label)
      if(!canChooseSeatCount(current.length+1)){setError('You can choose up to 6 seats');return current}
      return sortSeatLabels([...current,label])
    })
  }
  const hold=async()=>{
    if(!account){await update((draft)=>{draft.pendingSelection={eventId:event.id,seats:[...selected],from:location.pathname};return draft});navigate('/signin',{state:{from:location.pathname,selection:selected}});return}
    if(getActiveHold(data,account.id)){
      setError('You already have seats held. Resume checkout or release them first.')
      return
    }
    const unavailable=selected.filter((label)=>event.seats[label[0]][Number(label.slice(1))]!== 'available')
    if(unavailable.length){setError(`Seat ${sortSeatLabels(unavailable).join(', ')} is no longer free`);setSelected((current)=>current.filter((item)=>!unavailable.includes(item)));return}
    const holdId=code('HOLD')
    try {
      await update((draft)=>createSeatHold(draft,{id:holdId,eventId:event.id,accountId:account.id,seats:selected}))
      navigate(`/checkout/${holdId}`)
    } catch (holdError) {
      const detail=holdError instanceof Error?holdError.message:'Unknown error'
      setError(`Seats could not be held: ${detail}`)
    }
  }
  const shareEvent=async()=>{
    const url=`${window.location.origin}/events/${event.id}`
    if(navigator.share){try{await navigator.share({title:event.title,text:`${event.title} at ${event.venue}`,url});return}catch(error){if(error?.name==='AbortError')return}}
    try{await navigator.clipboard.writeText(url);setShare('Link copied')}catch{setShare(url)}
  }
  const total=selected.reduce((sum)=>sum+finalPricePaise(event.pricePaise),0)
  return (
    <div className="page seat-page">
      <Link className="back-link" to="/"><ArrowLeft size={18}/>Events</Link>
      {location.state?.eventNotice&&<div className="success-note" role="status" aria-live="polite">{location.state.eventNotice}</div>}
      <div className="seat-header"><h1>{event.title}</h1><p>{dateLabel(event.startsAt)} · {event.venue}, {event.city}</p></div>
      <div className="event-details"><p>{event.description}</p><p>{event.language} · Age {event.ageLimit}+ · <a href={event.mapUrl} target="_blank" rel="noreferrer">Open map</a></p><p><strong>{formatPaise(finalPricePaise(event.pricePaise))} a seat, fee included</strong></p><Link to="/refund-rules">Read refund rules</Link><button className="text-button" onClick={shareEvent}><Share2 size={16}/>Share event</button>{share&&<p className="share-fallback" role="status">{share}</p>}</div>
      {soldOut?(
        <div className="sold-out-panel"><strong>Sold out</strong>{account&&getActiveWaitlistEntry(data,event.id,account.id)
          ?<p>You already have an active waitlist entry.</p>
          :<button className="primary-button" onClick={async()=>{
            if(!account){navigate('/signin',{state:{from:`/events/${event.id}`}});return}
            try{
              await update((draft)=>joinWaitlist(draft,{id:code('WAIT'),eventId:event.id,accountId:account.id}))
              navigate('/tickets')
            }catch(joinError){
              const detail=joinError instanceof Error?joinError.message:'Unknown error'
              setError(`Could not join the waitlist: ${detail}`)
            }
          }}>Join waitlist</button>}</div>
      ):(
        <div className="seat-map-card">
          <div className="seat-map-scroll" ref={seatScrollRef}>
            <div className="stage">Stage</div>
            <div className="seat-map" role="grid" ref={seatMapRef}>
              {getSeatRows(event.seats).map(({row,seats})=><div className="seat-row" key={row}>
                <span>{row}</span>
                {seats.map(({number,status})=>{
                  const label=`${row}${number}`
                  const state=selected.includes(label)?'selected':status
                  return <button key={label} className={`seat ${state}`} aria-label={`Seat ${label}, ${state}`} disabled={state==='held'||state==='booked'||state==='offered'} onClick={()=>toggle(row,number)}>{state==='selected'?<Check size={15}/>:state==='held'?<Clock3 size={13}/>:state==='booked'||state==='offered'?<X size={13}/>:number}</button>
                })}
              </div>)}
            </div>
          </div>
          {seatMapOverflow&&<p className="seat-map-hint">Swipe to see more seats</p>}
          <div className="seat-legend"><span><i className="available"/>Available</span><span><i className="selected"><Check size={9}/></i>Selected</span><span><i className="held"><Clock3 size={9}/></i>Held</span><span><i className="booked"><X size={9}/></i>Booked</span></div>
        </div>
      )}
      {error&&<div className="error-banner" role="alert">{error}</div>}
      {selected.length>0&&<div className="booking-bar"><div><strong>{sortSeatLabels(selected).join(', ')}</strong><span>{selected.length} {selected.length===1?'seat':'seats'} · {formatPaise(total)}</span></div><button className="primary-button" onClick={hold}>Hold seats</button></div>}
    </div>
  )
}

function Checkout({data,update,account}) {
  const {holdId}=useParams()
  const navigate=useNavigate()
  const hold=data.holds[holdId]
  const [now,setNow]=useState(Date.now)
  const [busy,setBusy]=useState(false)
  const [paymentError,setPaymentError]=useState('')
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[])

  if(!hold)return <Navigate to="/" replace/>
  if(!account)return <Navigate to="/signin" replace/>
  if(hold.accountId!==account.id)return <Navigate to="/" replace/>
  if(hold.status==='paid')return <Navigate to={`/booking/${hold.bookingId}`} replace/>
  if(hold.status==='released')return <Navigate to={`/events/${hold.eventId}`} state={{eventNotice:'Your seats were released'}} replace/>
  const expiresAt=holdExpiry(new Date(hold.heldAt)).getTime()
  if(hold.status==='expired'||!Number.isFinite(expiresAt)||expiresAt<=now){
    return <Navigate to={`/events/${hold.eventId}`} state={{eventNotice:'Your hold expired'}} replace/>
  }
  const event=data.events.find((item)=>item.id===hold.eventId)
  if(!event)return <Navigate to="/" replace/>

  const seconds=Math.max(0,Math.ceil((expiresAt-now)/1000))
  const remaining=`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`
  const ticketPrice=hold.seats.length*event.pricePaise
  const fee=hold.seats.length*feePaise(event.pricePaise)
  const total=ticketPrice+fee
  const release=async()=>{
    try{
      await update((draft)=>releaseHold(draft,holdId))
      navigate(`/events/${event.id}`)
    }catch(error){
      const detail=error instanceof Error?error.message:'Unknown error'
      setPaymentError(`Seats could not be released: ${detail}`)
    }
  }
  const pay=async(success)=>{
    if(busy)return
    if(!success){
      setPaymentError('Payment failed. Your seats are still held. Try again.')
      return
    }
    if(Date.now()>=expiresAt){
      navigate(`/events/${event.id}`,{replace:true,state:{eventNotice:'Your hold expired'}})
      return
    }
    setBusy(true)
    setPaymentError('')
    const bookingId=code('BOOK')
    const orderedSeats=sortSeatLabels(hold.seats)
    const tickets=orderedSeats.map(()=>({id:code('TKT'),code:code('TKT')}))
    try{
      await update((draft)=>completeHold(draft,{
        holdId,
        accountId:account.id,
        bookingId,
        tickets,
        resaleRefundId:code('REF'),
      }))
      navigate(`/booking/${bookingId}`)
    }catch(error){
      const detail=error instanceof Error?error.message:'Unknown error'
      setPaymentError(`Payment could not be completed: ${detail}`)
    }finally{
      setBusy(false)
    }
  }

  return <div className="page checkout-page">
    <Link className="back-link" to={`/events/${event.id}`}><ArrowLeft size={18}/>Back to seats</Link>
    <h1>Checkout</h1>
    <div className="checkout-layout">
      <section className="card">
        <h2>Order summary</h2>
        <p>{sortSeatLabels(hold.seats).join(', ')}</p>
        <div className="summary-row"><span>Tickets</span><strong>{formatPaise(ticketPrice)}</strong></div>
        <div className="summary-row muted"><span>5% fee</span><strong>{formatPaise(fee)}</strong></div>
        <div className="tear-line"/>
        <div className="summary-row total"><span>Total</span><strong>{formatPaise(total)}</strong></div>
      </section>
      <section className="card">
        <h2>Demo payment</h2>
        <p className="hold-timer"><Clock3 size={16}/>Hold expires in {remaining}</p>
        <div className="cancel-rule"><strong>Cancellation refund</strong><p>Cancel until 6 hours before the show. 50% of the ticket price; the fee is not returned.</p></div>
        {paymentError&&<div className="error-banner" role="alert">{paymentError}</div>}
        <button className="primary-button" disabled={busy} onClick={()=>pay(true)}>{busy?'Processing…':'Simulate successful payment'}</button>
        <button className="secondary-button full" disabled={busy} onClick={()=>pay(false)}>Simulate failed payment</button>
        <button className="text-button" disabled={busy} onClick={release}>Release seats</button>
      </section>
    </div>
  </div>
  }

  function QR({value,compact=false}) {
    const [src,setSrc]=useState('')
    useEffect(()=>{QRCode.toDataURL(value,{width:compact?180:240,margin:4,color:{dark:'#000000',light:'#FFFFFF'}}).then(setSrc).catch(()=>setSrc(''))},[value,compact])
    return src?<img src={src} alt={`QR code ${value}`}/>:null
  }
  function TicketStub({ticket,event,compact=false}) {
    const showQr=shouldShowTicketQr(ticket)
    return <article className={`ticket-stub ${compact?'compact':''} ${showQr?'':'ticket-stub-qr-hidden'}`}>
      <div>
        <span className="status-pill">{ticket.status}</span>
        <h2>{event.title}</h2>
        <p>{dateLabel(event.startsAt)}</p>
        <p>{event.venue}, {event.city}</p>
        <div className="ticket-seat"><strong>Seat {ticket.seat}</strong></div>
      </div>
      {showQr&&<>
        <div className="tear-line vertical"/>
        <div className="ticket-qr">
          <QR value={ticket.code} compact={compact}/>
          <span>{ticket.code}</span>
          {!compact&&<Link to={`/tickets/${ticket.id}`}>View ticket</Link>}
        </div>
      </>}
    </article>
  }
  function Booking({data,account}) {
    const {id}=useParams()
    const booking=data.bookings[id]
    if(!isBookingOwner(booking,account))return <Navigate to="/tickets" replace/>
    const event=data.events.find((item)=>item.id===booking.eventId)||data.pastEvent
    const tickets=data.tickets.filter((ticket)=>ticket.bookingId===id)
    return <div className="page success-page"><div className="success-icon"><Check size={34}/></div><p className="eyebrow">Booking confirmed</p><h1>You’re going to {event.title}</h1>{tickets.map((ticket)=><TicketStub key={ticket.id} ticket={ticket} event={event} compact/>)}<Link className="primary-button" to="/tickets">View tickets</Link></div>
  }

  function Auth({data,update,mode}) {
    const register=mode==='register'
    const navigate=useNavigate()
    const location=useLocation()
    const [name,setName]=useState('')
    const [email,setEmail]=useState('')
    const [phone,setPhone]=useState('')
    const [password,setPassword]=useState('')
    const [confirm,setConfirm]=useState('')
    const [show,setShow]=useState(false)
    const [keep,setKeep]=useState(false)
    const [terms,setTerms]=useState(false)
    const [caps,setCaps]=useState(false)
    const [errors,setErrors]=useState({})
    const [busy,setBusy]=useState(false)

    const submit=async(event)=>{
      event.preventDefault()
      if(busy)return
      const next={}
      if(!email)next.email='Enter your email'
      if(password.length<8)next.password='Use at least 8 characters'
      if(register){
        if(!name.trim())next.name='Enter your name'
        if(phone&&!/^\d{10}$/.test(phone))next.phone='Enter 10 digits'
        if(password!==confirm)next.confirm='Passwords do not match'
        if(!terms)next.terms='Accept the terms'
      }
      setErrors(next)
      if(Object.keys(next).length)return

      setBusy(true)
      try{
        const normalizedEmail=email.toLowerCase()
        if(register){
          if(data.accounts.some((account)=>account.email===normalizedEmail)){
            setErrors({email:'An account with this email already exists'})
            return
          }
          await update((draft)=>{
            const id=code('USR')
            draft.accounts.push({
              id,
              name:name.trim(),
              email:normalizedEmail,
              phone,
              role:'customer',
              passwordHash:bcrypt.hashSync(password,10),
              reminders:true,
            })
            draft.session={accountId:id,keep}
            return draft
          })
        }else{
          const failed=data.failedAttempts?.[normalizedEmail]||{count:0,until:0}
          if(failed.until>Date.now()){
            setErrors({password:'Wait 1 minute before trying again'})
            return
          }
          const account=data.accounts.find((item)=>item.email===normalizedEmail)
          if(!account||!bcrypt.compareSync(password,account.passwordHash)){
            const now=Date.now()
            await update((draft)=>{
              draft.failedAttempts=draft.failedAttempts||{}
              draft.failedAttempts[normalizedEmail]=nextFailedAttemptState(
                draft.failedAttempts[normalizedEmail],
                now,
              )
              return draft
            })
            setErrors({password:'Email or password is incorrect'})
            return
          }
          await update((draft)=>{
            draft.session={accountId:account.id,keep}
            draft.failedAttempts=draft.failedAttempts||{}
            draft.failedAttempts[normalizedEmail]={count:0,until:0}
            return draft
          })
        }
        navigate(location.state?.from||(data.pendingSelection?.eventId?`/events/${data.pendingSelection.eventId}`:'/'),{replace:true})
      }catch(error){
        const detail=error instanceof Error?error.message:'Unknown error'
        setErrors({form:`Sign in could not be completed: ${detail}`})
      }finally{
        setBusy(false)
      }
    }

    return <div className="auth-page"><form className="auth-card" onSubmit={submit}>
      <Link className="brand-link" to="/">
        <img className="logo-light" src="/logo.svg" alt="FairSeat" onError={(event)=>{event.currentTarget.style.display='none'}}/>
        <img className="logo-dark" src="/logo-dark.svg" alt="FairSeat" onError={(event)=>{event.currentTarget.style.display='none'}}/>
      </Link>
      <h1>{register?'Create account':'Sign in'}</h1>
      <p className="demo-warning">Demo mode: do not use a real password.</p>
      {location.state?.authNotice&&<div className="success-note" role="status">{location.state.authNotice}</div>}
      {errors.form&&<div className="error-banner" role="alert">{errors.form}</div>}
      {register&&<label>Name<input value={name} onChange={(event)=>setName(event.target.value)} autoComplete="name"/><small className="field-error">{errors.name}</small></label>}
      <label>Email<input type="email" value={email} onChange={(event)=>setEmail(event.target.value)} autoComplete="email"/><small className="field-error">{errors.email}</small></label>
      {register&&<label>Phone (optional)<input inputMode="numeric" value={phone} onChange={(event)=>setPhone(event.target.value)} autoComplete="tel"/><small className="field-error">{errors.phone}</small></label>}
      <label>Password
        <div className="password-input">
          <input type={show?'text':'password'} value={password} onChange={(event)=>setPassword(event.target.value)} onKeyUp={(event)=>setCaps(event.getModifierState?.('CapsLock')||false)} autoComplete={register?'new-password':'current-password'}/>
          <button type="button" onClick={()=>setShow((value)=>!value)} aria-label={show?'Hide password':'Show password'}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button>
        </div>
        {caps&&<small className="field-warning">Caps Lock is on</small>}
        <small className="field-error">{errors.password}</small>
      </label>
      {register&&<>
        <label>Confirm password<input type={show?'text':'password'} value={confirm} onChange={(event)=>setConfirm(event.target.value)} autoComplete="new-password"/><small className="field-error">{errors.confirm}</small></label>
        <label className="check-label">
          <input type="checkbox" checked={terms} onChange={(event)=>setTerms(event.target.checked)}/>
          <span>I accept the <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.</span>
        </label>
        <small className="field-error">{errors.terms}</small>
      </>}
      {!register&&<div className="auth-options">
        <label className="check-label"><input type="checkbox" checked={keep} onChange={(event)=>setKeep(event.target.checked)}/><span>Keep me signed in</span></label>
        <Link to="/forgot-password">Forgot password</Link>
      </div>}
      <button className="primary-button" type="submit" disabled={busy}>{busy?'Please wait…':register?'Create account':'Sign in'}</button>
      <Link className="text-link" to={register?'/signin':'/register'}>{register?'Already have an account? Sign in':'Create account'}</Link>
      {!register&&<div className="demo-accounts"><strong>Demo accounts</strong><p>demo@fairseat.test / Demo@1234</p><p>demo2@fairseat.test / Demo@1234</p><p>organiser@fairseat.test / Org@12345</p></div>}
    </form></div>
  }

  function Forgot({data,update}) {
    const [email,setEmail]=useState('');const [link,setLink]=useState('');const [sent,setSent]=useState(false)
    const submit=async(e)=>{e.preventDefault();const id=code('RESET');await update((draft)=>{draft.resetLinks[id]={email,expiresAt:Date.now()+1800000,used:false};return draft});setLink(`${window.location.origin}/reset-password?code=${id}`);setSent(true)}
    return <div className="auth-page"><form className="auth-card" onSubmit={submit}><h1>Forgot password</h1><label>Email<input type="email" value={email} onChange={(e)=>setEmail(e.target.value)} required autoComplete="email"/></label>{sent&&<><div className="success-note">If an account exists for this email, we sent a link</div><div className="demo-reset"><strong>Demo link</strong><a href={link}>Open reset link</a></div></>}<button className="primary-button">Send reset link</button><Link className="text-link" to="/signin">Back to sign in</Link></form></div>
  }
  function Reset({data,update}) {
    const navigate=useNavigate(); const codeParam=new URLSearchParams(useLocation().search).get('code'); const reset=codeParam?data.resetLinks[codeParam]:null
    const [password,setPassword]=useState('');const [confirm,setConfirm]=useState('');const [message,setMessage]=useState('')
    const submit=async(e)=>{e.preventDefault();if(!reset||reset.used||reset.expiresAt<Date.now()){setMessage(reset?.used?'This reset link has already been used.':'This reset link has expired.');return}if(password.length<8||password!==confirm){setMessage('Use 8 characters and match both passwords.');return}await update((draft)=>{const account=draft.accounts.find((a)=>a.email===reset.email);if(account)account.passwordHash=bcrypt.hashSync(password,10);draft.session=null;draft.resetLinks[codeParam].used=true;return draft});navigate('/signin',{replace:true,state:{authNotice:'Password changed. Sign in.'}})}
    return <div className="auth-page"><form className="auth-card" onSubmit={submit}><h1>Reset password</h1>{message&&<div className="error-banner">{message}</div>}<label>New password<input type="password" value={password} onChange={(e)=>setPassword(e.target.value)} autoComplete="new-password"/></label><label>Confirm password<input type="password" value={confirm} onChange={(e)=>setConfirm(e.target.value)} autoComplete="new-password"/></label><button className="primary-button">Save new password</button></form></div>
  }

  function Tickets({data,update,account}) {
    const [tab,setTab]=useState('upcoming'); const navigate=useNavigate()
    const [now,setNow]=useState(Date.now)
    const [waitlistError,setWaitlistError]=useState('')
    useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer)},[])
    if(!account)return <div className="page empty-state"><Ticket size={32}/><h1>Sign in to see tickets</h1><button className="primary-button" onClick={()=>navigate('/signin')}>Sign in</button></div>
    const owned=data.tickets.filter((ticket)=>ticket.accountId===account.id)
    const {upcoming,past}=getTicketGroups(owned,data.events,data.pastEvent,now)
    const activeHold=getActiveHold(data,account.id)
    const waitlist=Object.values(data.waitlists).filter((entry)=>entry.accountId===account.id)
    return (
      <div className="page tickets-page">
        <h1>My tickets</h1>
        {waitlistError&&<div className="error-banner" role="alert">{waitlistError}</div>}
        <div className="tabs" role="tablist">
          {[['upcoming','Upcoming'],['past','Past'],['waitlist','Waitlist']].map(([value,label]) =>
            <button key={value} role="tab" aria-selected={tab===value} className={tab===value?'active':''} onClick={()=>setTab(value)}>{label}</button>)}
        </div>
        {tab==='waitlist' ? (
          waitlist.length ? waitlist.map((entry)=>{
            const event=data.events.find((e)=>e.id===entry.eventId)
            const left=entry.offerUntil?new Date(entry.offerUntil).getTime()-now:0
            const seconds=Math.max(0,Math.ceil(left/1000))
            const countdown=`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`
            return (
              <article className="card waitlist-card" key={entry.id}>
                <span className="status-pill">{entry.status}</span>
                <h2>{event?.title||'Event unavailable'}</h2>
                {event&&<p>{dateLabel(event.startsAt)}</p>}
                {entry.status==='offered' ? (
                  <>
                    <p>Offer ends in {countdown}</p>
                    {activeHold
                      ?<p>Resume or release your current hold before accepting this offer.</p>
                      :<button className="primary-button" onClick={async()=>{
                        const holdId=code('OFFER')
                        try{
                          await update((draft)=>acceptWaitlistOffer(draft,{entryId:entry.id,holdId,accountId:account.id}))
                          navigate(`/checkout/${holdId}`)
                        }catch(error){
                          const detail=error instanceof Error?error.message:'Unknown error'
                          setWaitlistError(`Offer could not be accepted: ${detail}`)
                        }
                      }}>Accept offer</button>}
                  </>
                ) : null}
                {['waiting','offered'].includes(entry.status)&&<button className="secondary-button" onClick={async()=>{
                  try{
                    await update((draft)=>leaveWaitlist(draft,entry.id))
                    setWaitlistError('')
                  }catch(error){
                    const detail=error instanceof Error?error.message:'Unknown error'
                    setWaitlistError(`Waitlist entry could not be left: ${detail}`)
                  }
                }}>Leave waitlist</button>}
              </article>
            )
          }) : <div className="empty-state"><Clock3 size={32}/><h2>No waitlist entries</h2></div>
        ) : (
          (tab==='upcoming'?upcoming:past).length ? (tab==='upcoming'?upcoming:past).map((ticket)=>{
            const event=ticket.eventId==='past-monsoon'?data.pastEvent:data.events.find((e)=>e.id===ticket.eventId)
            return <TicketStub key={ticket.id} ticket={ticket} event={event}/>
          }) : <div className="empty-state"><Ticket size={32}/><h2>{tab==='upcoming'?'No upcoming tickets':'No past tickets'}</h2></div>
        )}
      </div>
    )
  }

  function TicketDetail({data,update,account}) {
    const {id}=useParams()
    const ticket=data.tickets.find((item)=>item.id===id)
    const navigate=useNavigate()
    const [confirm,setConfirm]=useState(false)
    const [refundConfirm,setRefundConfirm]=useState(false)
    const [actionError,setActionError]=useState('')
    if(!ticket)return <Navigate to="/tickets" replace/>; if(!account||ticket.accountId!==account.id)return <Navigate to="/tickets" replace/>
    const event=ticket.eventId==='past-monsoon'?data.pastEvent:data.events.find((item)=>item.id===ticket.eventId)
    const refunds=getTicketRefunds(data,ticket.id)
    const refundTotal=getTicketRefundTotalPaise(data,ticket.id)
    const cancel=async()=>{
      try{
        await update((draft)=>cancelTicket(draft,{ticketId:ticket.id,refundId:code('REF')}))
        setConfirm(false)
        setActionError('')
      }catch(error){
        const detail=error instanceof Error?error.message:'Unknown error'
        setActionError(`Ticket could not be cancelled: ${detail}`)
      }
    }
    const claimFullRefund=async()=>{
      try{
        await update((draft)=>claimShowChangeRefund(draft,{ticketId:ticket.id,refundId:code('REF')}))
        setRefundConfirm(false)
        setActionError('')
      }catch(error){
        const detail=error instanceof Error?error.message:'Unknown error'
        setActionError(`Full refund could not be requested: ${detail}`)
      }
    }
    const advance=async(refundId)=>{
      try{
        await update((draft)=>{
          const current=draft.refunds[refundId]
          if(!current)throw new Error('Refund could not be found')
          current.status=current.status==='queued'?'sent':current.status==='sent'?'done':'done'
          return draft
        })
      }catch(error){
        const detail=error instanceof Error?error.message:'Unknown error'
        setActionError(`Refund status could not be updated: ${detail}`)
      }
    }
    const calendar=()=>{
      const start=new Date(event.startsAt).toISOString().replace(/[-:]/g,'').replace('.000Z','Z')
      const end=new Date(new Date(event.startsAt).getTime()+7200000).toISOString().replace(/[-:]/g,'').replace('.000Z','Z')
      const text=`BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nSUMMARY:${event.title}\nLOCATION:${event.venue}, ${event.city}\nDTSTART:${start}\nDTEND:${end}\nEND:VEVENT\nEND:VCALENDAR`
      const url=URL.createObjectURL(new Blob([text],{type:'text/calendar'}))
      const anchor=document.createElement('a')
      anchor.href=url
      anchor.download=`${event.title}.ics`
      anchor.click()
      URL.revokeObjectURL(url)
    }
    return <div className="page ticket-detail-page">
      <Link className="back-link" to="/tickets"><ArrowLeft size={18}/>My tickets</Link>
      {actionError&&<div className="error-banner" role="alert">{actionError}</div>}
      {ticket.status==='valid'&&ticket.showChanged&&<section className="success-note show-changed-notice" role="status">
        <p>This show has changed.</p>
        <button className="primary-button" onClick={()=>setRefundConfirm(true)}>Get full refund</button>
      </section>}
      <div className="detail-layout">
        <TicketStub ticket={ticket} event={event}/>
        <aside className="card">
          <h2>Receipt</h2>
          <div className="summary-row"><span>Ticket</span><strong>{formatPaise(ticket.pricePaise)}</strong></div>
          <div className="summary-row muted"><span>Fee</span><strong>{formatPaise(ticket.feePaise)}</strong></div>
          <div className="tear-line"/>
          <div className="summary-row total"><span>Paid</span><strong>{formatPaise(ticket.pricePaise+ticket.feePaise)}</strong></div>
          {refunds.length>0&&<div className="refund-status">
            <strong>Total refunded {formatPaise(refundTotal)}</strong>
            {refunds.map((refund)=><div className="refund-item" key={refund.id}>
              <strong>{refund.label||refund.reason} · {formatPaise(refund.amountPaise)} · {refund.status}</strong>
              <span>Promised {dateLabel(refund.promisedBy).split(' · ')[0]}</span>
              <button className="secondary-button" onClick={()=>advance(refund.id)}>Advance refund status</button>
            </div>)}
          </div>}
          {ticket.status==='valid'&&(canCancel(new Date(event.startsAt),new Date())
            ?<button className="danger-button" onClick={()=>setConfirm(true)}>Cancel ticket</button>
            :<p className="field-error">Cancellation closes 6 hours before the show.</p>)}
        </aside>
      </div>
      {confirm&&<div className="dialog-backdrop"><div className="dialog" role="dialog" aria-modal="true">
        <h2>Cancel seat {ticket.seat}?</h2>
        <p>You receive {formatPaise(cancelRefundPaise(ticket.pricePaise))}. The fee is not returned.</p>
        <button className="danger-button" onClick={cancel}>Confirm cancellation</button>
        <button className="secondary-button" onClick={()=>setConfirm(false)}>Keep ticket</button>
      </div></div>}
      {refundConfirm&&<div className="dialog-backdrop"><div className="dialog" role="dialog" aria-modal="true" aria-labelledby="changed-refund-title">
        <h2 id="changed-refund-title">Get a full refund?</h2>
        <p>You will receive {formatPaise(ticket.pricePaise+ticket.feePaise)} for your ticket and fee. Your seat will be released.</p>
        <button className="primary-button" onClick={claimFullRefund}>Confirm full refund</button>
        <button className="secondary-button" onClick={()=>setRefundConfirm(false)}>Keep ticket</button>
      </div></div>}
      <div className="ticket-actions">
        <button className="secondary-button" onClick={calendar}>Add to calendar</button>
        <button className="secondary-button" onClick={()=>window.print()}>Download or print</button>
      </div>
    </div>
  }

  function Settings({data,update,account,choice,setChoice}) {
    const [dialog,setDialog]=useState('')
    const [message,setMessage]=useState('')
    const [saveError,setSaveError]=useState('')
    const [name,setName]=useState(account?.name||'')
    const [phone,setPhone]=useState(account?.phone||'')
    const [password,setPassword]=useState('')
    const [newPassword,setNewPassword]=useState('')
    const [confirm,setConfirm]=useState('')
    const [passwordError,setPasswordError]=useState('')
    const [deleteError,setDeleteError]=useState('')
    const deletionBlockers=getAccountDeletionBlockers(data,account)

    const clearPasswordFields=()=>{
      setPassword('')
      setNewPassword('')
      setConfirm('')
      setPasswordError('')
      setDeleteError('')
    }
    const closeDialog=()=>{
      setDialog('')
      clearPasswordFields()
    }
    const openDialog=(nextDialog)=>{
      clearPasswordFields()
      setSaveError('')
      setDialog(nextDialog)
    }
    const save=async(updater,text)=>{
      setSaveError('')
      try{
        await update(updater)
        setMessage(text)
        closeDialog()
      }catch(error){
        const detail=error instanceof Error?error.message:'Unknown error'
        setSaveError(`Changes could not be saved: ${detail}`)
      }
    }
    const savePassword=async()=>{
      if(!bcrypt.compareSync(password,account.passwordHash)){
        setPasswordError('Current password is wrong')
        return
      }
      if(newPassword.length<8||newPassword!==confirm){
        setPasswordError('Use at least 8 characters and make both new passwords match.')
        return
      }
      await save((draft)=>{
        draft.accounts.find((item)=>item.id===account.id).passwordHash=bcrypt.hashSync(newPassword,10)
        return draft
      },'Password changed')
    }
    const deleteAccount=async()=>{
      if(!bcrypt.compareSync(password,account.passwordHash)){
        setDeleteError('Current password is wrong')
        return
      }
      await save((draft)=>{
        draft.accounts=draft.accounts.filter((item)=>item.id!==account.id)
        draft.session=null
        return draft
      },'Account deleted')
    }

    return <div className="page settings-page">
      <h1>Settings</h1>
      {message&&<div className="success-note" role="status">{message}</div>}
      {saveError&&<div className="error-banner" role="alert">{saveError}</div>}
      <section className="settings-card">
        <h2>Appearance</h2>
        <div className="theme-options">
          {[['light','Light'],['dark','Dark'],['system','Same as phone']].map(([value,label])=>
            <button key={value} className={choice===value?'selected':''} aria-pressed={choice===value} onClick={()=>{setChoice(value);setMessage(`${label} theme selected`)}}>{label}</button>)}
        </div>
      </section>
      {account?<>
        <section className="settings-card">
          <h2>Profile</h2>
          <button className="settings-row" onClick={()=>openDialog('profile')}><span><strong>Name</strong><small>{account.name}</small></span><ChevronRight size={18}/></button>
          <button className="settings-row" onClick={()=>openDialog('profile')}><span><strong>Phone</strong><small>{account.phone||'Not set'}</small></span><ChevronRight size={18}/></button>
        </section>
        <section className="settings-card">
          <h2>Security</h2>
          <button className="settings-row" onClick={()=>openDialog('password')}><span><strong>Change password</strong></span><ChevronRight size={18}/></button>
          <button className="settings-row" onClick={()=>openDialog('logout')}><span><strong>Sign out of all devices</strong></span><ChevronRight size={18}/></button>
        </section>
        <section className="settings-card">
          <h2>Notifications</h2>
          <label className="toggle-row">
            <span><strong>Optional event reminders</strong><small>Booking, offer, refund and show-change messages stay on.</small></span>
            <input type="checkbox" checked={account.reminders} onChange={(event)=>update((draft)=>{draft.accounts.find((item)=>item.id===account.id).reminders=event.target.checked;return draft})}/>
          </label>
          <p className="demo-warning">In demo mode, nothing is really sent.</p>
        </section>
        <section className="settings-card">
          <h2>Account</h2>
          <button className="settings-row" onClick={()=>openDialog('delete')}><span><strong>Delete account</strong></span><ChevronRight size={18}/></button>
        </section>
        <button className="danger-button" onClick={()=>openDialog('signout')}>Sign out</button>
      </>:<section className="settings-card">
        <h2>Account</h2>
        <Link className="settings-row" to="/signin"><span><strong>Sign in</strong></span><ChevronRight size={18}/></Link>
      </section>}
      <section className="settings-card">
        <h2>Help</h2>
        <Link className="settings-row" to="/help"><span><strong>Support and policies</strong></span><ChevronRight size={18}/></Link>
      </section>
      {dialog&&<div className="dialog-backdrop" onPointerDown={(event)=>{if(event.target===event.currentTarget)closeDialog()}}>
        <div className="dialog" role="dialog" aria-modal="true" aria-label={dialog}>
          {dialog==='profile'&&<>
            <h2>Edit profile</h2>
            <label>Name<input value={name} onChange={(event)=>setName(event.target.value)}/></label>
            <label>Phone<input value={phone} onChange={(event)=>setPhone(event.target.value)} inputMode="numeric"/></label>
            {phone&&!/^\d{10}$/.test(phone)&&<small className="field-error">Enter 10 digits</small>}
            <button className="primary-button" disabled={!name.trim()||(phone&&!/^\d{10}$/.test(phone))} onClick={()=>save((draft)=>{
              const profile=draft.accounts.find((item)=>item.id===account.id)
              profile.name=name.trim()
              profile.phone=phone
              return draft
            },'Profile saved')}>Save</button>
          </>}
          {dialog==='password'&&<>
            <h2>Change password</h2>
            <label>Current password<input type="password" value={password} onChange={(event)=>{setPassword(event.target.value);setPasswordError('')}} autoComplete="current-password"/></label>
            <label>New password<input type="password" value={newPassword} onChange={(event)=>{setNewPassword(event.target.value);setPasswordError('')}} autoComplete="new-password"/></label>
            <label>Confirm password<input type="password" value={confirm} onChange={(event)=>{setConfirm(event.target.value);setPasswordError('')}} autoComplete="new-password"/></label>
            {passwordError&&<small className="field-error" role="alert">{passwordError}</small>}
            <button className="primary-button" disabled={newPassword.length<8||newPassword!==confirm} onClick={()=>void savePassword()}>Save password</button>
          </>}
          {dialog==='logout'&&<>
            <h2>Sign out all devices?</h2>
            <button className="primary-button" onClick={()=>void save((draft)=>{draft.session=null;return draft},'Signed out on all devices')}>Sign out all devices</button>
          </>}
          {dialog==='signout'&&<>
            <h2>Sign out?</h2>
            <button className="primary-button" onClick={()=>void save((draft)=>{draft.session=null;return draft},'Signed out')}>Sign out</button>
          </>}
          {dialog==='delete'&&<>
            <h2>Delete account</h2>
            {!deletionBlockers.canDelete
              ?<p className="error-banner">{deletionBlockers.upcomingTickets?'You have upcoming tickets. ':''}{deletionBlockers.upcomingEvents?'You have upcoming organised events. ':''}{deletionBlockers.unfinishedRefunds?'You have unfinished refunds.':''}</p>
              :<>
                <label>Password<input type="password" value={password} onChange={(event)=>{setPassword(event.target.value);setDeleteError('')}} autoComplete="current-password"/></label>
                {deleteError&&<small className="field-error" role="alert">{deleteError}</small>}
                <button className="danger-button" disabled={!password} onClick={()=>void deleteAccount()}>Confirm delete</button>
              </>}
          </>}
          <button className="text-button" onClick={closeDialog}>Close</button>
        </div>
      </div>}
    </div>
  }

  function Policy({type,reset}) {
    const navigate=useNavigate()
    const [confirmReset,setConfirmReset]=useState(false)
    const content={
      help:['Help','Demo text: This local prototype does not provide live customer support.','Use Reset demo data to restore the sample shows and accounts.'],
      terms:['Terms','Demo text: FairSeat is a local prototype. Events, bookings and payments shown here are for demonstration only.'],
      privacy:['Privacy','Demo text: Account and ticket details are saved in this browser and are not sent to a FairSeat server.'],
      refund:['Refund rules','Cancel until 6 hours before the show for 50% of the ticket price. The fee is not returned.','Show changes or cancellations return ticket plus fee.'],
    }[type]
    const confirmResetData=()=>{
      reset()
      setConfirmReset(false)
      navigate('/',{replace:true})
    }

    return <div className="page policy-page">
      <button className="back-link" onClick={()=>navigate(-1)}><ArrowLeft size={18}/>Back</button>
      <h1>{content[0]}</h1>
      <section className="card">
        {content.slice(1).map((item)=><p key={item}>{item}</p>)}
        {type==='help'&&<p><Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy</Link></p>}
        {type==='help'&&reset&&<button className="danger-button" onClick={()=>setConfirmReset(true)}>Reset demo data</button>}
      </section>
      {confirmReset&&<div className="dialog-backdrop">
        <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="reset-demo-title">
          <h2 id="reset-demo-title">Reset demo data?</h2>
          <p>This replaces saved demo data with the original sample shows and accounts.</p>
          <button className="danger-button" onClick={confirmResetData}>Confirm reset</button>
          <button className="secondary-button" onClick={()=>setConfirmReset(false)}>Keep demo data</button>
        </section>
      </div>}
    </div>
  }
  function OrganiserGuard({account,children}) {return account?.role==='organiser'?children:<Navigate to="/" replace/>}
  function Organiser({data,account,update}) {
    const navigate=useNavigate()
    const [filter,setFilter]=useState('all')
    const [pendingPublish,setPendingPublish]=useState(null)
    const [publishingId,setPublishingId]=useState('')
    const [publishError,setPublishError]=useState('')
    const [pendingCancel,setPendingCancel]=useState(null)
    const [cancellingId,setCancellingId]=useState('')
    const [cancelError,setCancelError]=useState('')
    const publishing=useRef(false)
    const cancelling=useRef(false)
    const events=data.events.filter((event)=>event.organiserId===account.id)
    const counts={
      all:events.length,
      published:events.filter((event)=>event.status==='published').length,
      draft:events.filter((event)=>event.status==='draft').length,
      cancelled:events.filter((event)=>event.status==='cancelled').length,
    }
    const shown=filter==='all'?events:events.filter((event)=>event.status===filter)
    const filters=[['all','All'],['published','Published'],['draft','Drafts'],['cancelled','Cancelled']]
    const statusLabels={published:'Published',draft:'Draft',cancelled:'Cancelled'}

    const publishDraft=async()=>{
      if(!pendingPublish||publishing.current)return
      const errors=validateEventForPublish(pendingPublish)
      if(Object.keys(errors).length){
        const eventId=pendingPublish.id
        setPendingPublish(null)
        navigate(`/organiser/events/${eventId}`,{state:{validationErrors:errors}})
        return
      }

      publishing.current=true
      setPublishingId(pendingPublish.id)
      setPublishError('')
      try{
        await update((draft)=>{
          const index=draft.events.findIndex((event)=>event.id===pendingPublish.id&&event.organiserId===account.id)
          if(index<0)throw new Error('This event is no longer available.')
          if(draft.events[index].status!=='draft')throw new Error('This event is no longer a draft.')
          draft.events[index]={...draft.events[index],status:'published'}
          return draft
        })
        navigate(`/events/${pendingPublish.id}`,{state:{eventNotice:'Event published'}})
      }catch(error){
        const detail=error instanceof Error?error.message:'Unknown error'
        setPublishError(`Event could not be published: ${detail}`)
        setPendingPublish(null)
      }finally{
        publishing.current=false
        setPublishingId('')
      }
    }

    const confirmCancelEvent=async()=>{
      if(!pendingCancel||cancelling.current)return
      const eventToCancel=pendingCancel
      const refundIds=Object.fromEntries(data.tickets
        .filter((ticket)=>ticket.eventId===eventToCancel.id&&ticket.status==='valid')
        .map((ticket)=>[ticket.id,code('REF')]))
      cancelling.current=true
      setCancellingId(eventToCancel.id)
      setCancelError('')
      try{
        await update((draft)=>cancelOrganiserEvent(draft,{
          eventId:eventToCancel.id,
          organiserId:account.id,
          refundIds,
        }))
        setPendingCancel(null)
      }catch(error){
        const detail=error instanceof Error?error.message:'Unknown error'
        setCancelError(`Event could not be cancelled: ${detail}`)
        setPendingCancel(null)
      }finally{
        cancelling.current=false
        setCancellingId('')
      }
    }

    return <div className="page organiser-page">
      <div className="page-heading">
        <div><span className="eyebrow">Organiser</span><h1>Dashboard</h1></div>
        <button className="primary-button" onClick={()=>navigate('/organiser/events/new')}>Create event</button>
      </div>
      {publishError&&<div className="error-banner organiser-publish-error" role="alert">{publishError}</div>}
      {cancelError&&<div className="error-banner organiser-publish-error" role="alert">{cancelError}</div>}
      <div className="organiser-filters" role="group" aria-label="Filter events">
        {filters.map(([value,label])=><button
          key={value}
          type="button"
          className={`filter${filter===value?' active':''}`}
          aria-pressed={filter===value}
          onClick={()=>setFilter(value)}
        >{label} ({counts[value]})</button>)}
      </div>
      {shown.length===0
        ?<div className="empty-state organiser-empty"><h2>{filter==='all'?'No events yet':`No ${filter==='draft'?'draft':filter} events`}</h2><p>{filter==='all'?'Create an event to get started.':'There are no events in this filter.'}</p></div>
        :<div className="organiser-events">{shown.map((event)=>{
          const isDraft=event.status==='draft'
          const seats=Object.values(event.seats).flatMap((row)=>Object.values(row))
          const sold=seats.filter((seat)=>seat==='booked').length
          const waitlist=Object.values(data.waitlists).filter((entry)=>entry.eventId===event.id).length
          return <article className={`card organiser-event organiser-event-${event.status}`} key={event.id}>
            <div className="organiser-event-summary">
              <div className="organiser-event-title">
                <h2>{event.title}</h2>
                <span className={`event-status-label event-status-${event.status}`}>{statusLabels[event.status]||event.status}</span>
              </div>
              <p>{dateLabel(event.startsAt)} · {event.venue}</p>
              {isDraft&&<p className="draft-visibility-note">Not published yet. Customers cannot see this event.</p>}
            </div>
            {!isDraft&&<div className="organiser-metrics">
              <div><span>Seats sold</span><strong>{sold}</strong></div>
              <div><span>Waitlist</span><strong>{waitlist}</strong></div>
            </div>}
            <div className="organiser-actions">
              <button className="secondary-button" onClick={()=>navigate(`/organiser/events/${event.id}`)}>{isDraft?'Edit draft':'Edit event'}</button>
              {isDraft
                ?<button className="primary-button" disabled={publishingId===event.id} onClick={()=>setPendingPublish(event)}>{publishingId===event.id?'Publishing...':'Publish'}</button>
                :event.status==='published'
                  ?<Link className="secondary-button" to={`/organiser/checkin?event=${encodeURIComponent(event.id)}`}>Check in</Link>
                  :null}
              {event.status==='published'&&<button className="danger-button" disabled={cancellingId===event.id} onClick={()=>setPendingCancel(event)}>{cancellingId===event.id?'Cancelling...':'Cancel event'}</button>}
            </div>
          </article>
        })}</div>}
      <button className="secondary-button organiser-checkin-link" onClick={()=>navigate('/organiser/checkin')}>Open entry scan</button>
      {pendingPublish&&<div className="dialog-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="publish-draft-title">
        <h2 id="publish-draft-title">Publish {pendingPublish.title?.trim()||'this draft'}?</h2>
        <p>Customers will be able to find and book this event once it is published.</p>
        <button className="primary-button" disabled={publishingId===pendingPublish.id} onClick={()=>void publishDraft()}>{publishingId===pendingPublish.id?'Publishing...':'Confirm publish'}</button>
        <button className="secondary-button" disabled={publishingId===pendingPublish.id} onClick={()=>setPendingPublish(null)}>Cancel</button>
      </section></div>}
      {pendingCancel&&<div className="dialog-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-event-title">
        <h2 id="cancel-event-title">Cancel {pendingCancel.title}?</h2>
        <p>Customers will no longer be able to book this event. Valid tickets will be cancelled and refunded in full, including fees. Active holds and the waitlist will be closed.</p>
        <button className="danger-button" disabled={cancellingId===pendingCancel.id} onClick={()=>void confirmCancelEvent()}>{cancellingId===pendingCancel.id?'Cancelling...':'Confirm cancellation'}</button>
        <button className="secondary-button" disabled={cancellingId===pendingCancel.id} onClick={()=>setPendingCancel(null)}>Keep event</button>
      </section></div>}
    </div>
  }
  function EventEditor({data,update,account}) {
    const {id}=useParams()
    const navigate=useNavigate()
    const location=useLocation()
    const [draftId,setDraftId]=useState(null)
    const eventId=id||draftId
    const existing=eventId?data.events.find((event)=>event.id===eventId):null
    const [form,setForm]=useState(()=>{
      const inputs=existing?getIndiaDateTimeInputs(existing.startsAt):{date:'',time:''}
      return {
        title:existing?.title||'',
        description:existing?.description||'',
        type:existing?.type||'Theatre',
        city:existing?.city||'Pune',
        venue:existing?.venue||'',
        date:inputs.date,
        time:inputs.time,
        language:existing?.language||'Hindi',
        age:String(existing?.ageLimit||10),
        rules:existing?.rules||'',
        rows:String(existing?.rows||5),
        perRow:String(existing?.seatsPerRow||8),
        price:String(existing?existing.pricePaise/100:200),
      }
    })
    const [errors,setErrors]=useState(()=>location.state?.validationErrors||{})
    const [message,setMessage]=useState(()=>location.state?.draftNotice||'')
    const [saveError,setSaveError]=useState('')
    const [busyAction,setBusyAction]=useState(null)
    const [pendingPublish,setPendingPublish]=useState(null)
    const saving=useRef(false)
    const formRef=useRef(null)
    const saveErrorRef=useRef(null)
    const sold=existing&&Object.values(existing.seats).flatMap((row)=>Object.values(row)).some((seat)=>seat==='booked')
    const isDraft=existing?.status==='draft'

    useEffect(()=>{
      if(saveError){
        saveErrorRef.current?.scrollIntoView?.({behavior:'smooth',block:'center'})
        saveErrorRef.current?.focus()
      }
    },[saveError])

    useEffect(()=>{
      const firstInvalid=Object.keys(errors).find((field)=>errors[field])
      if(!firstInvalid)return
      const field=formRef.current?.querySelector(`[name="${firstInvalid}"]`)
      field?.scrollIntoView?.({behavior:'smooth',block:'center'})
      field?.focus()
    },[errors])

    if(eventId&&(!existing||existing.organiserId!==account.id))return <Navigate to="/organiser" replace/>

    const changeField=(field,value)=>{
      setForm((current)=>({...current,[field]:value}))
      setErrors((current)=>({...current,[field]:''}))
      setMessage('')
      setSaveError('')
    }

    const persist=async(event,status,isNewEvent)=>{
      if(saving.current)return
      saving.current=true
      setBusyAction(status)
      setMessage('')
      setSaveError('')
      try{
        await update((draft)=>{
          if(status==='published')return publishEvent(draft,event)
          draft.events=upsertEvent(draft.events,event)
          return draft
        })
        if(status==='draft'){
          setMessage('Draft saved. Publish it when you are ready.')
          setPendingPublish(null)
          if(!eventId){
            setDraftId(event.id)
            navigate(`/organiser/events/${event.id}`,{replace:true,state:{createdNewEvent:true,draftNotice:'Draft saved. Publish it when you are ready.'}})
          }
          return
        }
        navigate(`/events/${event.id}`,{state:{eventNotice:isNewEvent?'Event published':'Changes published'}})
      }catch(error){
        const detail=error instanceof Error?error.message:'Unknown error'
        setSaveError(`Event could not be saved: ${detail}`)
      }finally{
        saving.current=false
        setBusyAction(null)
      }
    }

    const submit=async(status)=>{
      if(saving.current)return
      const next=validateEventForPublish({
        title:form.title,
        venue:form.venue,
        startsAt:`${form.date}T${form.time}:00+05:30`,
        rows:form.rows,
        seatsPerRow:form.perRow,
        pricePaise:Number(form.price)*100,
      })
      setErrors(next)
      if(Object.keys(next).length){
        return
      }

      const rows=Number(form.rows)
      const perRow=Number(form.perRow)
      const startsAt=getEventStartsAt(form.date,form.time,existing?.startsAt)
      const mapUrl=eventMapUrl(existing,form.venue,form.city)
      const seats=createSeatLayout(rows,perRow,existing?.seats)
      const event={
        id:existing?.id||code('EVT'),
        title:form.title.trim(),
        description:form.description,
        type:form.type,
        city:form.city,
        venue:form.venue.trim(),
        startsAt,
        language:form.language.trim(),
        ageLimit:Number(form.age),
        rules:form.rules,
        rows,
        seatsPerRow:perRow,
        pricePaise:Math.round(Number(form.price)*100),
        status,
        organiserId:account.id,
        mapUrl,
        seats,
      }
      if(status==='published'&&existing&&!hasEventChanges(existing,event)){
        setMessage('No changes to publish')
        return
      }
      const isNewEvent=!eventId||location.state?.createdNewEvent===true
      if(status==='published'&&sold&&existing&&hasMaterialShowChange(existing,event)){
        setPendingPublish({event,isNewEvent})
        return
      }
      await persist(event,status,isNewEvent)
    }

    const confirmPublish=()=>{
      if(!pendingPublish)return
      void persist(pendingPublish.event,'published',pendingPublish.isNewEvent)
    }

    return <div className="page event-form-page">
      <Link className="back-link" to="/organiser"><ArrowLeft size={18}/>Dashboard</Link>
      <div className="event-editor-heading">
        <h1>{existing?(isDraft?'Edit draft':'Edit event'):'Create event'}</h1>
        {isDraft&&<span className="event-status-label event-status-draft">Draft</span>}
      </div>
      {message&&<div className="success-note" role="status" aria-live="polite">{message}</div>}
      {saveError&&<div ref={saveErrorRef} className="error-banner" role="alert" tabIndex="-1">{saveError}</div>}
      <form ref={formRef} className="event-form" onSubmit={(event)=>{event.preventDefault();void submit('draft')}}>
        <div className="form-grid">
          <label>Title<input name="title" value={form.title} onChange={(event)=>changeField('title',event.target.value)}/><small className="field-error">{errors.title}</small></label>
          <label>Type<select name="type" value={form.type} onChange={(event)=>changeField('type',event.target.value)}><option>Theatre</option><option>Music</option></select></label>
          <label>Description<textarea name="description" value={form.description} onChange={(event)=>changeField('description',event.target.value)}/></label>
          <label>City<select name="city" value={form.city} onChange={(event)=>changeField('city',event.target.value)}><option>Pune</option><option>Mumbai</option></select></label>
          <label>Venue<input name="venue" value={form.venue} onChange={(event)=>changeField('venue',event.target.value)}/><small className="field-error">{errors.venue}</small></label>
          <label>Map link<input value={eventMapUrl(existing,form.venue,form.city)} readOnly/></label>
          <label>Date<input name="date" type="date" value={form.date} onChange={(event)=>changeField('date',event.target.value)}/><small className="field-error">{errors.date}</small></label>
          <label>Time<input name="time" type="time" value={form.time} onChange={(event)=>changeField('time',event.target.value)}/></label>
          <label>Language<input name="language" value={form.language} onChange={(event)=>changeField('language',event.target.value)}/></label>
          <label>Age limit<input name="age" type="number" value={form.age} onChange={(event)=>changeField('age',event.target.value)}/></label>
          <label>Rules<textarea name="rules" value={form.rules} onChange={(event)=>changeField('rules',event.target.value)}/></label>
          <label>Rows<input name="rows" type="number" min="1" max="10" value={form.rows} disabled={sold} onChange={(event)=>changeField('rows',event.target.value)}/><small className="field-error">{errors.rows}</small></label>
          <label>Seats per row<input name="perRow" type="number" min="1" max="12" value={form.perRow} disabled={sold} onChange={(event)=>changeField('perRow',event.target.value)}/><small className="field-error">{errors.perRow}</small></label>
          <label>Ticket price (₹)<input name="price" type="number" min="1" step="0.01" value={form.price} onChange={(event)=>changeField('price',event.target.value)}/><small className="field-error">{errors.price}</small></label>
        </div>
        <div className="form-actions">
          {existing?.status!=='published'&&<button type="submit" className="secondary-button" disabled={busyAction!==null}>{busyAction==='draft'?'Saving...':'Save draft'}</button>}
          <button type="button" className="primary-button" disabled={busyAction!==null} onClick={()=>void submit('published')}>{busyAction==='published'?'Publishing...':existing?.status==='published'?'Publish changes':'Publish'}</button>
        </div>
      </form>
      {pendingPublish&&<div className="dialog-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="sold-change-title">
        <h2 id="sold-change-title">Publish changes to sold tickets?</h2>
        <p>Date, time, venue, city or language has changed while tickets are sold. Ticket holders can claim a full refund.</p>
        <button className="primary-button" disabled={busyAction!==null} onClick={confirmPublish}>{busyAction==='published'?'Publishing...':'Confirm publish'}</button>
        <button className="secondary-button" disabled={busyAction!==null} onClick={()=>setPendingPublish(null)}>Cancel</button>
      </section></div>}
    </div>
  }
  function CheckIn({data,update,account}) {
    const [codeValue,setCodeValue]=useState('')
    const [result,setResult]=useState('')
    const [checking,setChecking]=useState(false)
    const [cameraActive,setCameraActive]=useState(false)
    const video=useRef(null)
    const scanner=useRef(null)
    const checkingRef=useRef(false)
    const dataRef=useRef(data)
    const selectedEventRef=useRef('')
    const checkRef=useRef(null)
    const location=useLocation()
    const navigate=useNavigate()
    const [searchParams]=useSearchParams()
    const publishedEvents=data.events.filter((event)=>event.organiserId===account.id&&isCustomerVisibleEvent(event))
    const requestedEventId=searchParams.get('event')
    const selectedEvent=publishedEvents.find((event)=>event.id===requestedEventId)||publishedEvents[0]

    const check=async(value)=>{
      if(checkingRef.current)return
      const currentCode=String(value??'').trim().toUpperCase()
      const eventId=selectedEventRef.current
      const currentOutcome=checkInTicket(dataRef.current,{code:currentCode,eventId})
      if(currentOutcome.result!=='Valid'){
        setResult(currentOutcome.result)
        return
      }

      checkingRef.current=true
      setChecking(true)
      try{
        let outcome='Valid'
        await update((draft)=>{
          const transition=checkInTicket(draft,{code:currentCode,eventId})
          outcome=transition.result
          return transition.data
        })
        setResult(outcome)
      }catch(error){
        const detail=error instanceof Error?error.message:'Unknown error'
        setResult(`Ticket could not be checked in: ${detail}`)
      }finally{
        checkingRef.current=false
        setChecking(false)
      }
    }
    useEffect(()=>{
      dataRef.current=data
      selectedEventRef.current=selectedEvent?.id||''
      checkRef.current=check
    })
    useEffect(()=>()=> {
      if(!scanner.current)return
      scanner.current.stop()
      scanner.current.destroy()
      scanner.current=null
    },[])

    const start=async()=>{
      if(!window.isSecureContext){
        setResult('Camera needs localhost or HTTPS. Use manual entry.')
        return
      }
      try{
        if(!scanner.current){
          scanner.current=new QrScanner(video.current,(scan)=>{
            const value=typeof scan==='string'?scan:scan.data
            scanner.current?.stop()
            setCameraActive(false)
            void checkRef.current(value)
          },{returnDetailedScanResult:true})
        }
        await scanner.current.start()
        setCameraActive(true)
        setResult('')
      }catch(error){
        if(scanner.current){
          scanner.current.stop()
          scanner.current.destroy()
          scanner.current=null
        }
        setCameraActive(false)
        const detail=error instanceof Error?error.message:'Camera access was refused or unavailable'
        setResult(`Camera unavailable: ${detail}. Use manual entry.`)
      }
    }

    const selectEvent=(eventId)=>{
      setResult('')
      const next=new URLSearchParams(location.search)
      next.set('event',eventId)
      navigate({pathname:location.pathname,search:`?${next.toString()}`},{replace:true})
    }

    if(!selectedEvent)return <div className="page checkin-page">
      <Link className="back-link" to="/organiser"><ArrowLeft size={18}/>Dashboard</Link>
      <h1>Entry scan</h1>
      <div className="empty-state"><h2>No published events to scan</h2></div>
    </div>

    return <div className="page checkin-page">
      <Link className="back-link" to="/organiser"><ArrowLeft size={18}/>Dashboard</Link>
      <h1>Entry scan</h1>
      <label className="checkin-event-select">Event
        <select value={selectedEvent.id} onChange={(event)=>selectEvent(event.target.value)}>
          {publishedEvents.map((event)=><option key={event.id} value={event.id}>{event.title}</option>)}
        </select>
      </label>
      <div className="checkin-layout">
        <section className="card camera-card">
          <video ref={video} muted/>
          <button className="primary-button" disabled={cameraActive||checking} onClick={start}>{cameraActive?'Camera active':'Start camera'}</button>
        </section>
        <section className="card">
          <h2>Manual entry</h2>
          <label>Ticket code<input value={codeValue} onChange={(event)=>setCodeValue(event.target.value.toUpperCase())}/></label>
          <button className="primary-button" disabled={checking||!codeValue.trim()} onClick={()=>void check(codeValue)}>{checking?'Checking...':'Check ticket'}</button>
          {result&&<div className="scan-result" role="status">{result}</div>}
        </section>
      </div>
    </div>
  }
  function NotFound(){return <div className="page empty-state"><h1>Page not found</h1><p>The page you requested does not exist.</p><Link className="primary-button" to="/">Go home</Link></div>}

  export default function App(){return <BrowserRouter><Shell/></BrowserRouter>}
