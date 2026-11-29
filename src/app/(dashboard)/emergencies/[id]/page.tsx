'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { 
  CheckCircle, 
  Clock, 
  MapPin, 
  Droplets, 
  User, 
  Building2,
  ChevronLeft,
  Activity,
  AlertTriangle,
  Play,
  Check
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { IEmergencyRequest, IMatch } from '@/types';
import { formatTime, formatDate, elapsedTime } from '@/lib/utils/date';
import { SEVERITY_CONFIG, COMPONENT_LABELS } from '@/lib/engine/compatibility';
import {
  EMERGENCY_POLL_INTERVAL_MS,
  EmergencyPollingGuard,
  isAbortError,
} from '@/lib/utils/emergency-polling';
import { formatDistanceKm, getValidGeoLocation } from '@/lib/utils/location';

export default function EmergencyDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const id = params.id as string;

  const [emergency, setEmergency] = useState<IEmergencyRequest | null>(null);
  const [matches, setMatches] = useState<IMatch[]>([]);
  const [timeline, setTimeline] = useState<Array<{ _id: string; action: string; description: string; createdAt: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [selectionPending, setSelectionPending] = useState(false);
  const [receiptPending, setReceiptPending] = useState(false);
  const [escalationPending, setEscalationPending] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [pollingGuard] = useState(() => new EmergencyPollingGuard(id));

  useEffect(() => {
    const updateTime = () => setNowMs(Date.now());
    updateTime();
    const interval = setInterval(updateTime, EMERGENCY_POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  const fetchEmergency = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/emergencies/${id}`, { signal });
      if (res.ok) {
        const data = await res.json();
        if (data.success && pollingGuard.isResponseCurrent(id)) {
          setEmergency(data.data);
        }
      }
    } catch (error) {
      if (isAbortError(error)) return;
      console.error('Failed to fetch emergency:', error);
    }
  }, [id, pollingGuard]);

  const fetchMatches = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/emergencies/${id}/matches`, { signal });
      if (res.ok) {
        const data = await res.json();
        if (data.success && pollingGuard.isResponseCurrent(id)) {
          setMatches(data.data);
        }
      }
    } catch (error) {
      if (isAbortError(error)) return;
      console.error('Failed to fetch matches:', error);
    }
  }, [id, pollingGuard]);

  const fetchTimeline = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/emergencies/${id}/timeline`, { signal });
      if (res.ok) {
        const data = await res.json();
        if (data.success && pollingGuard.isResponseCurrent(id)) setTimeline(data.data);
      }
    } catch (error) {
      if (isAbortError(error)) return;
      console.error('Failed to fetch timeline:', error);
    }
  }, [id, pollingGuard]);

  useEffect(() => {
    pollingGuard.setActiveEmergencyId(id);
    setLoading(true);
    setEmergency(null);
    setMatches([]);
    setTimeline([]);

    const pollEmergency = async () => {
      const controller = pollingGuard.beginPoll(id);
      if (!controller) return;

      try {
        await Promise.all([
          fetchEmergency(controller.signal),
          fetchMatches(controller.signal),
          fetchTimeline(controller.signal),
        ]);
      } finally {
        pollingGuard.finishPoll(controller);
      }
    };
    void pollEmergency().finally(() => {
      if (pollingGuard.isResponseCurrent(id)) setLoading(false);
    });

    const interval = setInterval(() => {
      void pollEmergency();
    }, EMERGENCY_POLL_INTERVAL_MS);

    return () => {
      clearInterval(interval);
      pollingGuard.setActiveEmergencyId(null);
    };
  }, [id, pollingGuard, fetchEmergency, fetchMatches, fetchTimeline]);

  const handleRunMatching = () => {
    router.push(`/emergencies/${id}/matching`);
  };

  const updateStatus = async (status: string) => {
    const res = await fetch(`/api/emergencies/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, cancellationReason: status === 'CANCELLED' ? 'Cancelled by hospital operator' : undefined }),
    });
    if (res.ok) {
      await fetchEmergency();
      await fetchTimeline();
    }
  };

  const handleMatchAction = async (matchId: string, action: 'accept' | 'decline') => {
    setWorkflowError(null);
    try {
      const res = await fetch(`/api/matches/${matchId}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accept: action === 'accept' }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || `Unable to ${action} this match.`);
      }
      await Promise.all([fetchEmergency(), fetchMatches(), fetchTimeline()]);
    } catch (error) {
      setWorkflowError(error instanceof Error ? error.message : `Unable to ${action} this match.`);
    }
  };

  const handleEscalateTimeout = async () => {
    setEscalationPending(true);
    setWorkflowError(null);
    try {
      const response = await fetch(`/api/emergencies/${id}/escalate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        throw new Error(payload.message || 'Unable to escalate this request.');
      }
      await Promise.all([fetchEmergency(), fetchMatches(), fetchTimeline()]);
    } catch (error) {
      setWorkflowError(error instanceof Error ? error.message : 'Unable to escalate this request.');
    } finally {
      setEscalationPending(false);
    }
  };

  const handleSelectResource = async (matchId: string) => {
    setSelectionPending(true);
    setWorkflowError(null);
    try {
      const res = await fetch(`/api/emergencies/${id}/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Unable to select this resource.');
      await Promise.all([fetchEmergency(), fetchMatches(), fetchTimeline()]);
    } catch (error) {
      setWorkflowError(error instanceof Error ? error.message : 'Unable to select this resource.');
    } finally {
      setSelectionPending(false);
    }
  };

  const handleConfirmReceipt = async () => {
    setReceiptPending(true);
    setWorkflowError(null);
    try {
      const res = await fetch(`/api/emergencies/${id}/receipt`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Unable to confirm blood receipt.');
      await Promise.all([fetchEmergency(), fetchMatches(), fetchTimeline()]);
    } catch (error) {
      setWorkflowError(error instanceof Error ? error.message : 'Unable to confirm blood receipt.');
    } finally {
      setReceiptPending(false);
    }
  };

  if (loading || !emergency) {
    return <div className="flex items-center justify-center h-full min-h-[50vh]"><Activity className="animate-spin w-8 h-8" /></div>;
  }

  const severityConfig = SEVERITY_CONFIG[emergency.severity];
  const emergencyLocation = getValidGeoLocation(emergency.location);
  const selectedMatch = matches.find((match) => match._id === emergency.selectedMatchId);
  const hasActiveReservation = matches.some((match) => match.status === 'RESERVED');
  const canSelectResource =
    (user?.role === 'HOSPITAL' || user?.role === 'ADMIN') &&
    !emergency.selectedMatchId &&
    ['RESPONSES_RECEIVED', 'RESOURCE_SELECTED', 'ESCALATED'].includes(emergency.status);
  const canConfirmReceipt =
    user?.role === 'HOSPITAL' &&
    !!selectedMatch &&
    ['RESERVED', 'PROCESSING', 'IN_TRANSIT'].includes(emergency.status);
  
  const canRunMatching = (user?.role === 'HOSPITAL' || user?.role === 'ADMIN') && 
    (emergency.status === 'CREATED' || emergency.status === 'MATCHING' || emergency.status === 'RESOURCES_NOTIFIED' || emergency.status === 'ESCALATED');
  const canEscalateTimeout =
    (user?.role === 'HOSPITAL' || user?.role === 'ADMIN') &&
    ['RESOURCES_NOTIFIED', 'RESPONSES_RECEIVED', 'ESCALATED'].includes(emergency.status) &&
    !!emergency.responseDeadline &&
    new Date(emergency.responseDeadline).getTime() <= nowMs &&
    new Date(emergency.requiredBy).getTime() > nowMs &&
    !hasActiveReservation;

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-emerald-500';
    if (score >= 50) return 'text-amber-500';
    return 'text-red-500';
  };

  const timelineEvents = [
    { label: 'Request Created', time: emergency.createdAt, completed: true },
    { label: 'Matching Started', time: emergency.matchingStartedAt, completed: !!emergency.matchingStartedAt },
    { label: 'Resources Notified', time: emergency.status === 'RESOURCES_NOTIFIED' || emergency.status === 'RESPONSES_RECEIVED' || emergency.status === 'RESOURCE_SELECTED' || emergency.status === 'RESERVED' || emergency.status === 'IN_TRANSIT' || emergency.status === 'FULFILLED' ? new Date() : null, completed: ['RESOURCES_NOTIFIED', 'RESPONSES_RECEIVED', 'RESOURCE_SELECTED', 'RESERVED', 'IN_TRANSIT', 'FULFILLED'].includes(emergency.status) },
    { label: 'First Response', time: emergency.firstResponseAt, completed: !!emergency.firstResponseAt },
    { label: emergency.status === 'CANCELLED' ? 'Cancelled' : 'Fulfilled', time: emergency.fulfilledAt || emergency.cancelledAt, completed: !!(emergency.fulfilledAt || emergency.cancelledAt) }
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-6 p-1 md:p-2">
      {/* Header */}
      <div className="ops-panel flex flex-col justify-between gap-4 rounded-md p-4 md:flex-row md:items-center">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.push('/emergencies')}>
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-2xl md:text-3xl font-mono font-bold tracking-tight">{emergency.requestId}</h1>
            <div className="flex items-center gap-2 mt-1">
              <span className="font-mono text-sm text-muted-foreground">Elapsed: {elapsedTime(emergency.createdAt)}</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge className={`bg-${severityConfig.color}-500/10 text-${severityConfig.color}-500 hover:bg-${severityConfig.color}-500/20 border-${severityConfig.color}-500/20`}>
            {severityConfig.label.toUpperCase()} PRIORITY
          </Badge>
          <Badge variant="outline" className="uppercase">{emergency.status.replace(/_/g, ' ')}</Badge>
        </div>
      </div>

      {emergency.matchingMessage && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300/50 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{emergency.matchingMessage}</span>
        </div>
      )}
      {workflowError && (
        <div role="alert" className="rounded-md border border-red-300/50 bg-red-50 p-3 text-sm text-red-900">
          {workflowError}
        </div>
      )}

      {/* 3-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-10 gap-6">
        
        {/* Left Column - 40% (4/10) */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          <Card className="ops-panel">
            <CardHeader className="border-b border-border/70 bg-muted/20">
              <CardTitle className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-muted-foreground" />
                Request Information
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="grid grid-cols-2 gap-y-6 gap-x-4">
                <div className="col-span-2 flex justify-between items-start bg-white p-4 rounded-lg border border-border">
                  <div>
                    <p className="text-sm text-muted-foreground">Blood Group</p>
                    <div className="text-4xl font-bold text-red-500 mt-1">{emergency.bloodGroup}</div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm text-muted-foreground">Quantity</p>
                    <div className="text-2xl font-bold">{emergency.quantityFulfilled} / {emergency.quantity}</div>
                    <p className="text-xs text-muted-foreground">Units Required</p>
                  </div>
                </div>

                <div>
                  <p className="text-sm text-muted-foreground flex items-center gap-1.5"><Droplets className="w-4 h-4"/> Component</p>
                  <p className="font-medium mt-1">{COMPONENT_LABELS[emergency.component] || emergency.component}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground flex items-center gap-1.5"><User className="w-4 h-4"/> Patient Ref</p>
                  <p className="font-medium mt-1">{emergency.patientReference}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground flex items-center gap-1.5"><Clock className="w-4 h-4"/> Required By</p>
                  <p className="font-medium mt-1">{formatTime(emergency.requiredBy)} {formatDate(emergency.requiredBy)}</p>
                </div>
                {emergency.responseDeadline && (
                  <div>
                    <p className="text-sm text-muted-foreground flex items-center gap-1.5"><Clock className="w-4 h-4"/> Response Window</p>
                    <p className="font-medium mt-1">{formatTime(emergency.responseDeadline)} {formatDate(emergency.responseDeadline)}</p>
                  </div>
                )}
                <div>
                  <p className="text-sm text-muted-foreground flex items-center gap-1.5"><AlertTriangle className="w-4 h-4"/> Severity</p>
                  <p className="font-medium mt-1">{severityConfig.label}</p>
                </div>
                
                <div className="col-span-2 pt-4 border-t border-border">
                  <p className="text-sm text-muted-foreground flex items-center gap-1.5 mb-1"><Building2 className="w-4 h-4"/> Facility & Contact</p>
                  <p className="font-medium">{emergency.hospital?.name || 'Hospital'}</p>
                  <p className="text-sm text-foreground mt-0.5">{emergency.contactPerson} • {emergency.contactPhone}</p>
                  <p className="text-sm text-muted-foreground mt-1 flex items-start gap-1"><MapPin className="w-4 h-4 shrink-0 mt-0.5"/> {emergencyLocation ? `${emergency.address}, ${emergency.city}` : 'Location unavailable'}</p>
                  {emergencyLocation && (
                    <Link href={`/map?emergencyId=${encodeURIComponent(emergency._id)}`} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:text-destructive">
                      <MapPin className="h-4 w-4" /> View nearby resources
                    </Link>
                  )}
                </div>

                {emergency.notes && (
                  <div className="col-span-2 bg-white p-3 rounded-lg border border-border text-sm">
                    <span className="font-medium text-foreground">Notes:</span> <span className="text-muted-foreground">{emergency.notes}</span>
                  </div>
                )}
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3 pt-4 border-t border-border">
              {canRunMatching && (
                <Button className="w-full bg-primary hover:bg-primary/90 text-white" onClick={handleRunMatching}>
                  <Play className="w-4 h-4 mr-2" />
                  Run Matching Engine
                </Button>
              )}
              {canEscalateTimeout && (
                <Button
                  className="w-full"
                  variant="outline"
                  disabled={escalationPending}
                  onClick={handleEscalateTimeout}
                >
                  {escalationPending ? 'Escalating response window...' : 'Escalate timed-out response window'}
                </Button>
              )}
              <div className="flex gap-3 w-full">
                {(user?.role === 'HOSPITAL' || user?.role === 'ADMIN') && emergency.status !== 'CANCELLED' && emergency.status !== 'FULFILLED' && (
                  <Button onClick={() => updateStatus('CANCELLED')} variant="outline" className="w-full text-red-500 hover:text-red-400 hover:bg-red-500/10 border-red-500/20">
                    Cancel Request
                  </Button>
                )}
                {canConfirmReceipt && (
                  <Button onClick={handleConfirmReceipt} disabled={receiptPending} className="w-full">
                    <Check className="mr-2 h-4 w-4" />
                    {receiptPending ? 'Confirming receipt...' : selectedMatch?.resourceType === 'DONOR' ? 'Confirm donation received' : 'Confirm blood receipt'}
                  </Button>
                )}
              </div>
            </CardFooter>
          </Card>
          <Card className="ops-panel">
            <CardHeader><CardTitle className="text-lg">REQUEST TIMELINE</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {timeline.map((event) => (
                <div key={event._id} className="border-l-2 border-red-500/40 pl-3">
                  <p className="text-sm font-medium">{event.description}</p>
                  <p className="text-xs text-muted-foreground">{new Date(event.createdAt).toLocaleString()}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Center Column - 30% (3/10) */}
        <div className="lg:col-span-3 flex flex-col gap-6">
          <Card className="ops-panel flex h-full flex-col">
            <CardHeader className="border-b border-border/70 bg-muted/20 pb-4">
              <div className="flex justify-between items-center">
                <CardTitle className="text-lg">MATCHED RESOURCES</CardTitle>
                <Badge variant="secondary" className="bg-accent text-accent-foreground">{matches.length}</Badge>
              </div>
            </CardHeader>
            <CardContent className="pt-4 flex-1 overflow-y-auto max-h-[800px] p-4 flex flex-col gap-4">
              <AnimatePresence>
                {matches.length === 0 ? (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center p-8 text-muted-foreground bg-white rounded-lg border border-border border-dashed">
                    <p>No matches found.</p>
                    {canRunMatching && <p className="text-sm mt-2">Run matching engine to find compatible resources.</p>}
                  </motion.div>
                ) : (
                  matches.map((match, i) => (
                    <motion.div 
                      key={match._id}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.1 }}
                    >
                      <Card className="relative overflow-hidden border-border/70 bg-muted/20">
                        <div className="absolute top-0 left-0 w-1 h-full bg-border" />
                        <CardContent className="p-4 flex flex-col gap-3">
                          <div className="flex justify-between items-start">
                            <div className="flex items-center gap-2">
                              <Badge variant="outline" className="font-mono text-xs text-muted-foreground">#{match.rank}</Badge>
                              <span className="font-medium text-sm">{match.resourceType === 'BLOOD_BANK' ? match.bloodBank?.name || 'Blood Bank' : match.donor?.userId || 'Donor'}</span>
                            </div>
                            <div className={`text-2xl font-bold font-mono ${getScoreColor(match.score)}`}>
                              {match.score}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            <Badge variant="secondary" className="text-[10px] uppercase bg-accent">{match.resourceType.replace('_', ' ')}</Badge>
                            <Badge variant="secondary" className="text-[10px] uppercase bg-accent">{match.compatibilityType.replace('_', ' ')}</Badge>
                            <Badge variant={match.isVerified ? 'default' : 'outline'} className={match.isVerified ? 'bg-accent text-accent-foreground border-border text-[10px]' : 'text-[10px]'}>
                              {match.isVerified ? 'VERIFIED' : 'PENDING'}
                            </Badge>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground mt-1">
                            <div className="flex items-center gap-1"><MapPin className="w-3 h-3"/> {formatDistanceKm(match.distanceKm)}</div>
                            <div className="flex items-center gap-1"><Droplets className="w-3 h-3"/> {match.availableQuantity} Units</div>
                          </div>
                          
                          <div className="text-xs text-muted-foreground space-y-1 mt-1 border-t border-border pt-2">
                            {match.reasons.map((r, idx) => (
                              <div key={idx} className="flex items-start gap-1.5">
                                <Check className="w-3 h-3 mt-0.5 text-muted-foreground shrink-0"/>
                                <span>{r}</span>
                              </div>
                            ))}
                          </div>

                          <div className="flex justify-between items-center mt-2 pt-3 border-t border-border">
                            <Badge variant="outline" className={`text-[10px] ${match.status === 'ACCEPTED' ? 'text-emerald-500 border-emerald-500/20' : match.status === 'DECLINED' ? 'text-red-500 border-red-500/20' : 'text-amber-500 border-amber-500/20'}`}>
                              {match.status}
                            </Badge>

                            {user?.role && ['BLOOD_BANK', 'DONOR'].includes(user.role) && match.resourceUserId === user._id && match.responseAvailability?.canRespond && (
                              <div className="flex gap-2">
                                <Button size="sm" variant="outline" className="h-7 text-xs border-border hover:bg-accent" onClick={() => handleMatchAction(match._id, 'decline')}>
                                  Decline
                                </Button>
                                <Button size="sm" className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700" onClick={() => handleMatchAction(match._id, 'accept')}>
                                  Accept
                                </Button>
                              </div>
                            )}
                            {user?.role && ['BLOOD_BANK', 'DONOR'].includes(user.role) && match.resourceUserId === user._id && ['RESERVED_BY_OTHER', 'RESOURCE_SELECTED', 'RESPONSE_WINDOW_CLOSED', 'REQUEST_EXPIRED', 'REQUEST_CLOSED'].includes(match.responseAvailability?.state || '') && (
                              <span className="text-xs text-muted-foreground">
                                {match.responseAvailability?.state === 'RESERVED_BY_OTHER'
                                  ? 'Reserved by another resource'
                                  : match.responseAvailability?.state === 'RESOURCE_SELECTED'
                                    ? 'Another resource was selected'
                                    : match.responseAvailability?.state === 'RESPONSE_WINDOW_CLOSED'
                                      ? 'Response window closed'
                                      : 'Request is no longer active'}
                              </span>
                            )}
                            {emergency.selectedMatchId === match._id && (
                              <Badge variant="default" className="bg-emerald-600">SELECTED</Badge>
                            )}
                            {canSelectResource && ['ACCEPTED', 'RESERVED'].includes(match.status) && (
                              <Button
                                size="sm"
                                className="h-7 text-xs"
                                disabled={selectionPending}
                                onClick={() => handleSelectResource(match._id)}
                              >
                                {selectionPending ? 'Selecting...' : 'Select resource'}
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    </motion.div>
                  ))
                )}
              </AnimatePresence>
            </CardContent>
          </Card>
        </div>

        {/* Right Column - 30% (3/10) */}
        <div className="lg:col-span-3 flex flex-col gap-6">
          <Card className="ops-panel">
            <CardHeader className="border-b border-border/70 bg-muted/20 pb-4">
              <CardTitle className="text-lg flex items-center gap-2">
                <Clock className="w-5 h-5 text-muted-foreground" />
                REQUEST TIMELINE
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-6 relative">
              <div className="absolute left-8 top-8 bottom-8 w-px bg-border" />
              <div className="space-y-8 relative">
                {timelineEvents.map((evt, i) => (
                  <div key={i} className={`flex gap-4 items-start ${!evt.completed && evt.time == null ? 'opacity-40' : ''}`}>
                    <div className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center shrink-0 border-2 bg-white ${
                      evt.completed ? 'border-emerald-500 text-emerald-500' : 
                      evt.time ? 'border-primary text-primary' :
                      'border-border text-muted-foreground'
                    }`}>
                      {evt.completed ? <CheckCircle className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                    </div>
                    <div className="pt-1.5">
                      <p className={`text-sm font-medium ${evt.completed ? 'text-foreground' : 'text-muted-foreground'}`}>{evt.label}</p>
                      {evt.time && (
                        <p className="text-xs text-muted-foreground mt-1 font-mono">
                          {formatTime(evt.time)}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {user?.role === 'ADMIN' && (
            <Card className="bg-white border-border border-dashed">
              <CardContent className="p-4 flex flex-col gap-4">
                <div>
                  <h3 className="text-sm font-medium text-red-500 mb-1 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4"/> Escalation Controls</h3>
                  <p className="text-xs text-muted-foreground">Current Search Radius: <span className="font-mono text-foreground">{emergency.searchRadiusKm} km</span></p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="w-full border-border hover:bg-accent text-primary text-xs">
                    Expand Radius (+5km)
                  </Button>
                  <Button variant="destructive" size="sm" className="w-full text-xs">
                    Escalate Priority
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
