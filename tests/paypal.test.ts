import {expect,it,vi} from 'vitest';
import {paymentConfig,validatePaymentWebhook,PAYPAL_REQUIRED_EVENTS,validateLitePlan,approvalURL,paidMonthEnd,paymentEvent,assertPayPalCertUrl,assertFreshTransmission,PayPalService,type PayPalConfig} from '../server/paypal-core';
const c:PayPalConfig={environment:'sandbox',clientId:'client',secret:'secret',planId:'P-TEST',webhookId:'WH-TEST',origin:'https://www.publestudio.com',supabaseUrl:'https://test.supabase.co',adminKey:'sb_secret_private',anonKey:'public'};
const plan=()=>({status:'ACTIVE',billing_cycles:[{tenure_type:'REGULAR',frequency:{interval_unit:'MONTH',interval_count:1},total_cycles:0,pricing_scheme:{fixed_price:{currency_code:'USD',value:'9.00'}}}]});
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status});
it('keeps checkout disabled until deliberately configured; rejects unsafe origins',()=>{
 expect(paymentConfig({})).toBeNull();const env={PAYPAL_CHECKOUT_ENABLED:'true',PAYPAL_ENVIRONMENT:'sandbox',PAYPAL_CLIENT_ID:'c',PAYPAL_CLIENT_SECRET:'s',PAYPAL_LITE_PLAN_ID:'p',PAYPAL_WEBHOOK_ID:'w',APP_ORIGIN:'https://www.publestudio.com',VITE_SUPABASE_URL:c.supabaseUrl,SUPABASE_SECRET_KEY:'private',VITE_SUPABASE_ANON_KEY:'public'};
 expect(paymentConfig(env)?.environment).toBe('sandbox');expect(paymentConfig({...env,PAYPAL_LITE_PLAN_ID:'',PAYPAL_PLAN_ID:'P-EXISTING'})?.planId).toBe('P-EXISTING');expect(paymentConfig({...env,PAYPAL_PLAN_ID:'P-ALIAS'})?.planId).toBe('p');expect(paymentConfig({...env,APP_ORIGIN:'https://evil.invalid/path'})).toBeNull();expect(paymentConfig({...env,PAYPAL_ENVIRONMENT:'production'})).toBeNull();
});
it('accepts only the advertised monthly USD 9 plan without trial, extra tax or setup fees',()=>{
 expect(()=>validateLitePlan(plan())).not.toThrow();for(const edit of [(p:ReturnType<typeof plan>)=>{p.billing_cycles[0].pricing_scheme.fixed_price.value='19';},(p:ReturnType<typeof plan>)=>{p.billing_cycles[0].frequency.interval_unit='YEAR';},(p:ReturnType<typeof plan>)=>{p.billing_cycles.push({...p.billing_cycles[0],tenure_type:'TRIAL'});},(p:ReturnType<typeof plan>&{payment_preferences?:{setup_fee:{value:string}}})=>{p.payment_preferences={setup_fee:{value:'1'}};},(p:ReturnType<typeof plan>&{taxes?:{percentage:string}})=>{p.taxes={percentage:'15'};},(p:ReturnType<typeof plan>&{quantity_supported?:boolean})=>{p.quantity_supported=true;}]){const p=plan();edit(p);expect(()=>validateLitePlan(p)).toThrow();}
});
it('rejects foreign approval links and clamps monthly paid periods correctly',()=>{
 expect(approvalURL([{rel:'approve',href:'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=test'}],'sandbox')).toContain('sandbox.paypal.com');expect(()=>approvalURL([{rel:'approve',href:'https://paypal.com.evil.invalid/'}],'live')).toThrow();expect(paidMonthEnd('2024-01-31T10:00:00Z')).toBe('2024-02-29T10:00:00.000Z');
 expect(()=>paymentEvent({event_type:'PAYMENT.SALE.COMPLETED',resource:{id:'SALE',state:'completed',amount:{currency:'USD',total:'1'},create_time:'2024-01-01'}})).toThrow();
});
it('uses durable request IDs and server-fixed price and owner association for checkout',async()=>{
 const send=vi.fn().mockResolvedValueOnce(json({access_token:'access'})).mockResolvedValueOnce(json(plan())).mockResolvedValueOnce(json({id:'attempt-1',created_at:new Date().toISOString()})).mockResolvedValueOnce(json({id:'I-TEST',status:'APPROVAL_PENDING',links:[{rel:'approve',href:'https://www.sandbox.paypal.com/approve'}]})).mockResolvedValueOnce(json([]));
 const out=await new PayPalService(c,send).start('author');expect(out.approvalUrl).toBe('https://www.sandbox.paypal.com/approve');const create=send.mock.calls[3];const b=JSON.parse(create[1].body);expect(b.plan_id).toBe('P-TEST');expect(b.custom_id).toBe('attempt-1');expect(b.application_context.return_url).toBe(`${c.origin}/billing?paypal=returned`);expect(create[1].headers['PayPal-Request-Id']).toBe('attempt-1');expect(send.mock.calls[2][1].headers.apikey).toBe(c.adminKey);expect(send.mock.calls[2][1].headers.Authorization).toBeUndefined();
});
it('does not write any billing data for an invalid webhook signature',async()=>{
 const send=vi.fn().mockResolvedValueOnce(json({access_token:'access'})).mockResolvedValueOnce(json({verification_status:'FAILURE'}));const h={'paypal-auth-algo':'SHA256withRSA','paypal-cert-url':'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-test','paypal-transmission-id':'tx-1','paypal-transmission-sig':'sig','paypal-transmission-time':new Date().toISOString()};await expect(new PayPalService(c,send).webhook({id:'spoofed'},h)).rejects.toThrow('signature');expect(send.mock.calls.every(call=>!String(call[0]).includes('supabase'))).toBe(true);
});
it('rejects webhook certificates and stale transmissions before contacting PayPal verification',async()=>{
 expect(()=>assertPayPalCertUrl('https://evil.invalid/v1/notifications/certs/CERT-test','sandbox')).toThrow('certificate');
 expect(()=>assertPayPalCertUrl('https://api.sandbox.paypal.com/v1/notifications/certs/CERT-test','sandbox')).not.toThrow();
 expect(()=>assertFreshTransmission(new Date(Date.now()-10*60_000).toISOString())).toThrow('Stale');
 const send=vi.fn();await expect(new PayPalService(c,send).webhook({id:'spoofed'},{'paypal-auth-algo':'SHA256withRSA','paypal-cert-url':'https://evil.invalid/cert','paypal-transmission-id':'tx-1','paypal-transmission-sig':'sig','paypal-transmission-time':new Date().toISOString()})).rejects.toThrow();
 expect(send).not.toHaveBeenCalled();
});
it('checks subscription ownership and plan before updating a snapshot',async()=>{
 const send=vi.fn().mockResolvedValueOnce(json({plan_id:c.planId,custom_id:'another-attempt',status:'ACTIVE'}));await expect(new PayPalService(c,send).sync({id:'attempt-1',paypal_id:'I-TEST',plan_id:c.planId},'token')).rejects.toThrow('verification');expect(send).toHaveBeenCalledTimes(1);
});
it('requires a real authenticated session instead of trusting a return query or decoded token',async()=>{
 const send=vi.fn().mockResolvedValue(json({error:'invalid'},401));await expect(new PayPalService(c,send).authenticate('Bearer forged')).rejects.toThrow('Sign in');expect(send.mock.calls[0][0]).toBe(`${c.supabaseUrl}/auth/v1/user`);
});

it('checks credentials, fixed Lite pricing and the billing database without creating a subscription',async()=>{
 const send=vi.fn().mockResolvedValueOnce(json({access_token:'access'})).mockResolvedValueOnce(json(plan())).mockResolvedValueOnce(json({url:c.origin+'/api/paypal?action=webhook',event_types:PAYPAL_REQUIRED_EVENTS.map(name=>({name}))})).mockResolvedValueOnce(new Response(null,{status:405})).mockResolvedValueOnce(json([])).mockResolvedValueOnce(json([]));
 expect(await new PayPalService(c,send).readiness()).toBe(true);expect(send.mock.calls).toHaveLength(6);expect(send.mock.calls.slice(1).every(call=>['GET','HEAD'].includes(call[1].method))).toBe(true);expect(send.mock.calls.every(call=>!String(call[0]).includes('/v1/billing/subscriptions'))).toBe(true);
});
it('does not report readiness for a mismatched plan',async()=>{const wrong=plan();wrong.billing_cycles[0].pricing_scheme.fixed_price.value='19';const send=vi.fn().mockResolvedValueOnce(json({access_token:'access'})).mockResolvedValueOnce(json(wrong));await expect(new PayPalService(c,send).readiness()).rejects.toThrow('USD 9');expect(send).toHaveBeenCalledTimes(2);});

it('checks the webhook app, callback destination, events and public reachability before reporting readiness',async()=>{
 const webhook={url:c.origin+'/api/paypal?action=webhook',event_types:PAYPAL_REQUIRED_EVENTS.map(name=>({name}))};
 expect(validatePaymentWebhook(webhook,c.origin)).toBe(webhook.url);
 expect(()=>validatePaymentWebhook({...webhook,url:'https://elsewhere.invalid/api/paypal?action=webhook'},c.origin)).toThrow('endpoint');
 expect(()=>validatePaymentWebhook({...webhook,event_types:[{name:'BILLING.SUBSCRIPTION.ACTIVATED'}]},c.origin)).toThrow('missing');
 const send=vi.fn().mockResolvedValueOnce(json({access_token:'access'})).mockResolvedValueOnce(json(plan())).mockResolvedValueOnce(json(webhook)).mockResolvedValueOnce(new Response(null,{status:401}));
 await expect(new PayPalService(c,send).readiness()).rejects.toThrow('blocked or unreachable');expect(send).toHaveBeenCalledTimes(4);
});
