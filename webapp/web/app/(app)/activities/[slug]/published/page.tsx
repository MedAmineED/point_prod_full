import { Suspense } from 'react';
import { ActivityPointProd } from '@/components/ActivityPointProd';
import { SkeletonBoard } from '@/components/ui';

export default function Page() {
  return <Suspense fallback={<SkeletonBoard />}><ActivityPointProd mode="published" /></Suspense>;
}
