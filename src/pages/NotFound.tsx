import { useNavigate } from 'react-router-dom';
import { Compass, Home } from 'lucide-react';
import { Button, EmptyState } from '@renderer/ui';

function NotFoundComp(): React.ReactElement {
  const navigate = useNavigate();
  return (
    <EmptyState
      size="page"
      className="h-full"
      icon={<Compass />}
      title="页面不存在"
      description="这个地址没有对应的页面，可能是链接已失效。"
      action={
        <Button variant="primary" icon={<Home />} onClick={() => void navigate('/')}>
          返回项目列表
        </Button>
      }
    />
  );
}

export const NotFound = NotFoundComp;
