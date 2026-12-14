-- All values are fictional. Timestamps are UTC, like Prisma's timestamp columns.
SET TIME ZONE 'UTC';
INSERT INTO "Workspace" (id,name,"updatedAt") VALUES ('studio','Orbit Studio',now());
INSERT INTO "EmailAccount" (id,"workspaceId",email,name,"smtpHost","smtpPort","smtpUser","smtpPass","imapHost","imapPort","imapUser","dailyLimit")
VALUES ('alex','studio','alex@orbit.example','Alex Morgan','smtp.example',587,'alex','','imap.example',993,'alex',350),
       ('mia','studio','mia@orbit.example','Mia Park','smtp.example',587,'mia','','imap.example',993,'mia',250);

INSERT INTO "Campaign" (id,name,status,"workspaceId","createdAt","updatedAt",schedule)
SELECT id,name,status,'studio',now() - age * interval '1 day',now(),
'{"days":[1,2,3,4,5],"start":"09:00","end":"17:00","timezone":"America/Chicago"}'::jsonb
FROM (VALUES ('founders','SaaS founders','ACTIVE',71), ('partners','Agency partnerships','ACTIVE',69),
  ('launch','Product launch','ACTIVE',64), ('design','Design studios','PAUSED',62),
  ('community','Community roundtable','DRAFT',1)) c(id,name,status,age);

INSERT INTO "CampaignStep" (id,"campaignId","order",subject,body)
SELECT id||'-first',id,1,CASE id WHEN 'founders' THEN 'A quick question about {{companyName}}'
 WHEN 'partners' THEN 'Partnering with {{companyName}}' WHEN 'launch' THEN 'An early look at Orbit'
 ELSE 'Studio roundtable invitation' END,
 '<p>Hi {{firstName}},</p><p>We’re hosting a small roundtable for product teams next Thursday. Would you like to join us?</p><p>Alex</p>'
FROM "Campaign";
INSERT INTO "CampaignStep" (id,"campaignId","order",subject,body,"waitDays")
SELECT id||'-next',id,2,'Re: Studio roundtable','<p>Hi {{firstName}}, would you like a copy of the discussion guide?</p>',4 FROM "Campaign";
INSERT INTO "CampaignStepVariant" (id,"stepId",name,subject,body,weight)
SELECT 'intro-'||v,id,v,CASE WHEN v='A' THEN subject ELSE 'Roundtable with {{companyName}}' END,body,50
FROM "CampaignStep",unnest(ARRAY['A','B']) v WHERE id='founders-first';

-- Seed one cohort per day. Repeated events are intentional.
CREATE TEMP TABLE samples AS
WITH days AS (
 SELECT d, CASE WHEN d<30 THEN (ARRAY[220,285,268,343,386,315,371,423,351,282,327,314,373,406,359,430,454,374,331,368,406,395,448,483,421,357,407,458,427,495])[30-d] ELSE 220+(d*81)%182 END AS n
 FROM generate_series(0,59) d
), contacts AS (
 SELECT d,i,n, 'contact-'||d||'-'||i AS id, (ARRAY['founders','partners','launch','design'])[1+((i*7+d)%10)/3] AS campaign,
 (ARRAY['Olivia','Ethan','Amara','Noah','Maya','James','Sofia','Liam','Avery','Theo','Leah','Lucas','Zoe','Cameron','Nina','Felix','Naomi','Elliot','Riley','Jordan'])[1+(i+d*9)%20] AS first,
 (ARRAY['Martinez','Chen','Patel','Kim','Davis','Nguyen','Brooks','Carter','Williams','Silva','Morgan','Walker','Reyes','Shah','Wells','Allen','Ross','Bennett','Stone','Hughes','Wilson','Hall','Yang'])[1+(i*3+d*7)%23] AS last,
 (ARRAY['Linear','Arcade','Northwind','Pixelcraft','Studio Oak','Fable','Rise','Atlas','Fjord','Layer','Daylight','Pioneer','Spline','Meridian','Brightside','Acme'])[1+(i+d*3)%16] AS company,
 CASE WHEN d=0 THEN now() - (85 + i / 6.0) * interval '1 minute' ELSE current_date - d + time '08:00' + i * interval '1 minute' END AS ts,
 ((i*67+d*41)%100 < (CASE WHEN d<30 THEN 49 ELSE 42 END)+(d*13)%18) AS opened,
 ((i*37+d*13)%100 < (CASE WHEN d<30 THEN 5 ELSE 4 END)+(d*7)%6) AS replied,
 (i%(105+(d*27)%64)=0) AS bounced
 FROM days, LATERAL generate_series(1,n) i
)
SELECT *, CASE WHEN i%2=0 THEN 'alex' ELSE 'mia' END AS account FROM contacts
WHERE d>1 OR campaign<>'design';

INSERT INTO "Lead" (id,"campaignId",email,"firstName","lastName","companyName",status,"currentStep","assignedAccountId","createdAt","updatedAt","lastReadAt")
SELECT id,campaign,lower(first||'.'||last||'.'||(d*1000+i)||'@example.com'),first,last,company,
 CASE WHEN bounced THEN 'BOUNCED' WHEN replied THEN 'REPLIED' ELSE 'CONTACTED' END,1,account,ts,ts,now() FROM samples;
INSERT INTO "Lead" (id,"campaignId",email,"firstName","lastName","companyName","updatedAt","createdAt")
SELECT 'pending-'||i, (ARRAY['founders','partners','launch','community'])[1+i%4], 'guest'||i||'@example.org','Sam','Lee','Horizon',now(),now()-interval '8 days' FROM generate_series(1,350) i;
INSERT INTO "EmailLog" (id,"leadId","campaignId","emailAccountId",type,"sentAt",subject,"bodySnippet","variantId")
SELECT s.id||kind,s.id,campaign,account,kind,ts+offset_mins*interval '1 minute',
 CASE WHEN kind='REPLIED' THEN 'Re: ' ELSE '' END || replace(step.subject,'{{companyName}}',company),
 CASE WHEN kind='REPLIED' THEN (ARRAY['Thanks for reaching out! Could you send over the agenda and the start time?',
 'This sounds interesting. Can I bring our head of design along?',
 'Thursday works for us. Please send me a calendar invite.',
 'I would love to see the discussion guide before we meet. Thanks, Alex!',
 'Could we join remotely? Our team is spread across three time zones.'])[1+i%5]
 WHEN kind='SENT' THEN 'Hi '||first||', we’re hosting a small roundtable for product teams next Thursday. Would you like to join us?' END,
 CASE WHEN campaign='founders' AND kind='SENT' THEN CASE WHEN i%2=0 THEN 'intro-A' ELSE 'intro-B' END END
FROM samples s JOIN "CampaignStep" step ON step.id=campaign||'-first',
 LATERAL (VALUES ('SENT',0,true),('OPENED',11,(opened OR replied) AND NOT bounced),('REPLIED',32,replied AND NOT bounced),('BOUNCED',5,bounced)) events(kind,offset_mins,enabled)
WHERE enabled;
INSERT INTO "EmailLog" (id,"leadId","campaignId","emailAccountId",type,"sentAt",subject,"bodySnippet")
SELECT id||'followup', id,campaign,account,'SENT',ts+interval '4 days','Re: Studio roundtable','Can I share the discussion guide?'
FROM samples WHERE d>=4 AND NOT bounced AND NOT replied AND i%5=0 AND (campaign<>'design' OR d>6) AND ts+interval '4 days'<now()-interval '2 hours';
-- Stagger the latest events for the activity list and inbox.
WITH recent AS (
 SELECT id,row_number() OVER (PARTITION BY type ORDER BY "sentAt" DESC,id) AS rn,type
 FROM "EmailLog" WHERE "leadId" LIKE 'contact-0-%'
)
UPDATE "EmailLog" l SET "sentAt"=now() - (CASE r.type WHEN 'REPLIED' THEN 2 WHEN 'OPENED' THEN 7 ELSE 11 END + (r.rn-1)*15)*interval '1 minute'
FROM recent r WHERE l.id=r.id AND r.rn<=3 AND r.type<>'BOUNCED';
UPDATE "Lead" SET "lastReadAt"=null WHERE id IN (SELECT "leadId" FROM "EmailLog" WHERE type='REPLIED' ORDER BY "sentAt" DESC LIMIT 8);
INSERT INTO "Template" (id,"workspaceId",name,content,"updatedAt") VALUES ('invite','studio','Roundtable invite','<p>Hi {{firstName}}, can I send you an invite to our next roundtable?</p>',now());
INSERT INTO "SenderTemplate" (id,"workspaceId",name,subject,body,"updatedAt") VALUES ('news','studio','Product update','What’s new at Orbit','<p>Hi {{firstName}}, here’s our monthly update.</p>',now());
INSERT INTO "SenderLeadGroup" (id,"workspaceId",name,"updatedAt") VALUES ('events','studio','Event attendees',now());
INSERT INTO "SenderLead" (id,"groupId",email,"firstName","lastName",company) SELECT id,'events',email,"firstName","lastName","companyName" FROM "Lead" ORDER BY id LIMIT 32;
INSERT INTO "SenderCampaign" (id,"workspaceId",name,"templateId","leadGroupId","totalLeads","updatedAt") VALUES ('monthly','studio','Monthly newsletter','news','events',32,now());
INSERT INTO "BlockedEmail" (id,"workspaceId",email,reason) VALUES ('blocked','studio','unsubscribe@example.org','Opted out');
DROP TABLE samples;
