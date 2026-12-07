'use client'

import { startTransition, useActionState, type FormEvent } from 'react'

/**
 * Like useActionState, but submitted through onSubmit so the form keeps what was typed when a save
 * is refused (a form action would clear it). The button that was pressed is sent too.
 */
export function useForm<S>(fn: (prev: Awaited<S>, f: FormData) => Promise<S>, initial: Awaited<S>) {
  const [state, dispatch, pending] = useActionState<S, FormData>(fn, initial)
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null
    const data = new FormData(e.currentTarget, submitter)
    startTransition(() => dispatch(data))
  }
  return [state, onSubmit, pending] as const
}
