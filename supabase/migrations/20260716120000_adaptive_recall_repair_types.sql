-- Adaptive Grounded Recall Repair adds a distinct Prescription selection
-- layer. It never changes FSRS values or the original review transaction.

alter type public.daily_prescription_queue_type
  add value if not exists 'recall_repair_follow_up';

alter type public.daily_prescription_reason_code
  add value if not exists 'recall_repair_follow_up';
